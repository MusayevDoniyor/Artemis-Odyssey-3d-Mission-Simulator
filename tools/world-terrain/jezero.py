"""Bakes the Jezero landing area from the maps made for Perseverance's own landing.

Usage: python jezero.py OUT_DIR   (needs numpy and a network connection)
HiRISE 1 m near the site, CTX 20 m around it, then the global HRSC/MOLA blend and MOLA. Frame: x is the
flight direction, y up, z to the right. Only the craft's shadowed noise is smoothed; no relief is invented.
"""
import json
import os
import sys
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from geotiff import Tif

BASE = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/'
LAT, LON, BEARING = 18.4447, 77.4508, 100.0      # Octavia E. Butler Landing; flown roughly west to east
R = 3_396_190.0
N = 1024
CELLS = [2.5, 10.0, 60.0, 400.0, 1500.0]
SUN_ELEVATION, SUN_AZIMUTH = 24.0, -125.0
OUT = sys.argv[1]


class Map:
    """A window of a longitude/latitude map around the site."""

    def __init__(self, path, reach, every=1, metres=True):
        t = Tif(BASE + path)
        sx, sy = t.val(33550)[:2]
        ox, oy = t.val(33922)[3:5]
        k = np.radians(1) * (3396190.0 if 'Global_463' not in path and 'global_463' not in path else 3396000.0) if metres else 1.0
        self.fx, self.fy = k / sx, k / sy
        self.cx, self.cy = -ox / sx - 0.5, oy / sy - 0.5
        half = reach / (np.radians(1) * R)
        r0 = int(max(0, self.cy - (LAT + half) * self.fy))
        r1 = int(min(t.h, self.cy - (LAT - half) * self.fy + 2))
        wide = half / np.cos(np.radians(LAT + half))
        c0 = int(max(0, self.cx + (LON - wide) * self.fx))
        c1 = int(min(t.w, self.cx + (LON + wide) * self.fx + 2))
        off = np.array(t.val(273, r0, r1))
        b = t.bits // 8
        rows = list(range(0, r1 - r0, every))

        def get(i):
            return np.frombuffer(t.get(int(off[i]) + c0 * b, (c1 - c0) * b), t.dt())[::every].astype(np.float32)

        with ThreadPoolExecutor(24) as jobs:
            self.a = np.stack(list(jobs.map(get, rows)))
        self.a[self.a < -30000] = np.nan
        self.r0, self.c0, self.every = r0, c0, every
        print(path.split('/')[-1], self.a.shape, 'gaps', float(np.isnan(self.a).mean()), flush=True)

    def at(self, la, lo):
        r = (self.cy - la * self.fy - self.r0) / self.every
        c = (self.cx + lo * self.fx - self.c0) / self.every
        h, w = self.a.shape
        edge = np.minimum(np.minimum(r, h - 2 - r), np.minimum(c, w - 2 - c))
        r, c = np.clip(r, 0, h - 1.001), np.clip(c, 0, w - 1.001)
        i, j = r.astype(int), c.astype(int)
        f, g = r - i, c - j
        a = self.a
        v = (a[i, j] * (1 - f) + a[i + 1, j] * f) * (1 - g) + (a[i, j + 1] * (1 - f) + a[i + 1, j + 1] * f) * g
        return v, edge


phi, lam, b = np.radians(LAT), np.radians(LON), np.radians(BEARING)
UP = np.array([np.cos(phi) * np.cos(lam), np.cos(phi) * np.sin(lam), np.sin(phi)])
NORTH = np.array([-np.sin(phi) * np.cos(lam), -np.sin(phi) * np.sin(lam), np.cos(phi)])
EAST = np.array([-np.sin(lam), np.cos(lam), 0])
AHEAD = NORTH * np.cos(b) + EAST * np.sin(b)
RIGHT = np.cross(AHEAD, UP)


def geo(x, z):
    d = np.maximum(np.hypot(x, z), 1e-6)
    a = d / R
    s = np.sin(a) / d
    p = [np.cos(a) * UP[i] + s * (x * AHEAD[i] + z * RIGHT[i]) for i in range(3)]
    return np.degrees(np.arcsin(np.clip(p[2], -1, 1))), np.degrees(np.arctan2(p[1], p[0]))


fine = Map('mars2020_trn/HiRISE/JEZ_hirise_soc_006_DTM_MOLAtopography_DeltaGeoid_1m_Eqc_latTs0_lon0_blend40.tif', 5200, 2)
ctx = Map('mars2020_trn/CTX/JEZ_ctx_B_soc_008_DTM_MOLAtopography_DeltaGeoid_20m_Eqc_latTs0_lon0.tif', 40000)
hrsc = Map('Mars/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif', 200_000, 1, metres=False)
mola = Map('Mars_MGS_MOLA_DEM_mosaic_global_463m.tif', 1_090_000, 3)


def layered(x, z):
    la, lo = geo(x, z)
    h, _ = mola.at(la, lo)
    for m, soft in ((hrsc, 60), (ctx, 40), (fine, 100)):
        v, edge = m.at(la, lo)
        w = np.clip(edge / soft, 0, 1)
        w = np.where(np.isnan(v), 0, w * w * (3 - 2 * w))
        h = h * (1 - w) + np.nan_to_num(v) * w
    return h


base = float(layered(np.zeros(1), np.zeros(1))[0])
grid = [(np.arange(N) - N / 2) * c for c in CELLS]
tiles = [layered(*np.meshgrid(g, g)) - base for g in grid]


def bilinear(a, r, c):
    r, c = np.clip(r, 0, N - 1.001), np.clip(c, 0, N - 1.001)
    i, j = r.astype(int), c.astype(int)
    f, g = r - i, c - j
    return (a[i, j] * (1 - f) + a[i + 1, j] * f) * (1 - g) + (a[i, j + 1] * (1 - f) + a[i + 1, j + 1] * f) * g


for n in range(4):
    x, z = np.meshgrid(grid[n], grid[n])
    outer = bilinear(tiles[n + 1], z / CELLS[n + 1] + N / 2, x / CELLS[n + 1] + N / 2)
    e = np.clip((N / 2 * CELLS[n] - np.maximum(abs(x), abs(z))) / (60 * CELLS[n]), 0, 1)
    e = e * e * (3 - 2 * e)
    tiles[n] = tiles[n] * e + outer * (1 - e)


def height(x, z):
    out = np.empty_like(x)
    reach = np.maximum(abs(x), abs(z))
    inner = 0.0
    for n, cell in enumerate(CELLS):
        lim = (N / 2 - 2) * cell if n < 4 else np.inf
        m = (reach >= inner) & (reach < lim)
        if m.any():
            out[m] = bilinear(tiles[n], z[m] / cell + N / 2, x[m] / cell + N / 2)
        inner = lim
    return out


az = np.radians(SUN_AZIMUTH)


def sunlight(n):
    x, z = np.meshgrid(grid[n][::2], grid[n][::2])
    h = tiles[n][::2, ::2]
    horizon = np.full_like(h, -9.0)
    d = 1.5 * CELLS[n]
    while d < 60_000:
        horizon = np.maximum(horizon, (height(x + np.cos(az) * d, z + np.sin(az) * d) - h - d * d / (2 * R)) / d)
        d *= 1.09
    lit = np.clip((SUN_ELEVATION - np.degrees(np.arctan(horizon))) / 0.7 + 0.5, 0, 1)
    r, c = np.mgrid[0:N, 0:N] / 2
    return bilinear(np.pad(lit, ((0, N // 2), (0, N // 2)), 'edge'), np.minimum(r, N / 2 - 1), np.minimum(c, N / 2 - 1))


with ThreadPoolExecutor(4) as jobs:
    light = list(jobs.map(sunlight, range(5)))
levels = []
for n, cell in enumerate(CELLS):
    h = tiles[n]
    lo, hi = float(h.min()), float(h.max())
    q = np.round((h - lo) / (hi - lo) * 65535).astype(np.int64)
    dq = np.diff(q, axis=1, prepend=0) & 0xFFFF
    data = np.concatenate([(dq & 255).astype(np.uint8).ravel(), (dq >> 8).astype(np.uint8).ravel(), np.round(light[n] * 255).astype(np.uint8).ravel()])
    comp = zlib.compress(data.tobytes(), 6)
    with open(os.path.join(OUT, f'jezero_{n}.bin'), 'wb') as f:
        f.write(comp)
    levels.append({'file': f'jezero_{n}.bin', 'cell': cell, 'min': round(lo, 3), 'max': round(hi, 3)})
    print(n, round(lo), round(hi), 'lit %.2f' % light[n].mean(), len(comp) // 1024, 'KB')
gy, gx = np.gradient(tiles[0], 2.5)
s = np.degrees(np.arctan(np.hypot(gx, gy)))
print('slope median', np.median(s), 'p95', np.percentile(s, 95), 'at site', s[506:518, 506:518].max())
meta = {'world': 'mars', 'size': N, 'levels': levels, 'latitude': LAT, 'longitude': LON, 'bearing': BEARING, 'elevation': round(base), 'aim': [0, 0],
        'sun': {'elevation': SUN_ELEVATION, 'azimuth': SUN_AZIMUTH}}
with open(os.path.join(OUT, 'jezero.json'), 'w', newline='\n') as f:
    json.dump(meta, f, indent=1)
    f.write('\n')
print(meta['elevation'])
