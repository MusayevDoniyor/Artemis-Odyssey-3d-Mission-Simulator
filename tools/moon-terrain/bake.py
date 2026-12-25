"""Bakes the Mons Mouton landing area from NASA LOLA laser altimetry.

Usage: python bake.py SITE20.tif LDEM_80S_80MPP_ADJ.TIF LDEM_16.IMG OUT_DIR   (needs numpy)
Sources and licence: assets-src/SOURCES.md. The result is five square height tiles centred on the
landing site, each with a sunlight mask, in the approach frame: x downrange, y up, z to the right.
Relief finer than 5 m does not exist in the data; small craters below that size are generated.
"""
import json
import os
import struct
import sys
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np

SITE_TIF, WIDE_TIF, GLOBE_IMG, OUT = sys.argv[1:5]
R = 1_737_400.0
N = 1024
CELLS = [2.5, 10.0, 80.0, 640.0, 2560.0]
SUN_AZIMUTH = -125.0     # degrees from downrange toward +z: from the left and behind
SUN_DECLINATION = -1.5   # southern summer, the best light the pole ever gets


def read_tif(path):
    """Minimal reader for the two files used here: a plain strip TIFF and a deflated, tiled BigTIFF."""
    raw = np.memmap(path, dtype=np.uint8, mode='r')
    big = raw[2] == 43
    head, count, entry = ('<Q', '<Q', '<HHQ') if big else ('<I', '<H', '<HHI')
    word = struct.calcsize(head)
    at = 8 if big else 4
    o = struct.unpack(head, raw[at:at + word].tobytes())[0]
    first = o + struct.calcsize(count)
    n = struct.unpack(count, raw[o:first].tobytes())[0]
    code = {3: 'H', 4: 'I', 12: 'd', 16: 'Q'}
    tag = {}
    for i in range(n):
        p = first + (struct.calcsize(entry) + word) * i
        v = p + struct.calcsize(entry)
        t, ty, c = struct.unpack(entry, raw[p:v].tobytes())
        if ty not in code:
            continue
        ln = struct.calcsize(code[ty]) * c
        src = v if ln <= word else struct.unpack(head, raw[v:v + word].tobytes())[0]
        tag[t] = struct.unpack('<%d%s' % (c, code[ty]), raw[src:src + ln].tobytes())
    assert tag[258][0] == 32 and tag[339][0] == 3, 'expected 32-bit floats'
    w, h, packed = tag[256][0], tag[257][0], tag.get(259, (1,))[0]
    out = np.empty((h, w), np.float32)
    if 324 in tag:
        assert packed == 8 and tag[317][0] == 3, 'expected deflate with the float predictor'
        tw, th = tag[322][0], tag[323][0]
        across = -(-w // tw)
        for k, (p, ln) in enumerate(zip(tag[324], tag[325])):
            b = np.frombuffer(zlib.decompress(raw[p:p + ln].tobytes()), np.uint8).reshape(th, tw * 4)
            b = np.cumsum(b, axis=1, dtype=np.uint8).reshape(th, 4, tw)
            t = np.ascontiguousarray(b.transpose(0, 2, 1)).view('>f4').reshape(th, tw)
            r, c = (k // across) * th, (k % across) * tw
            out[r:r + th, c:c + tw] = t[:h - r, :w - c]
    else:
        assert packed == 1, 'compressed strips'
        for k, p in enumerate(tag[273]):
            out[k] = np.frombuffer(raw[p:p + w * 4].tobytes(), '<f4')
    return out, tag[33550][0], tag[33922][3], tag[33922][4]


def bilinear(a, r, c):
    h, w = a.shape
    r = np.clip(r, 0, h - 1.001)
    c = np.clip(c, 0, w - 1.001)
    i, j = r.astype(int), c.astype(int)
    f, g = r - i, c - j
    return (a[i, j] * (1 - f) + a[i + 1, j] * f) * (1 - g) + (a[i, j + 1] * (1 - f) + a[i + 1, j + 1] * f) * g


site, sc, sx, sy = read_tif(SITE_TIF)
wide, wc, wx, wy = read_tif(WIDE_TIF)
globe = np.fromfile(GLOBE_IMG, '<i2').reshape(2880, 5760).astype(np.float32) * 0.5
print('site', site.shape, 'wide', wide.shape, wc, wx, wy, float(wide.min()), float(wide.max()))

# --- landing point: a level, open spot with a crater wall close by, where the computer first aims
Y0, X0 = 1740, 1740
half = 160
z = site[Y0 - half - 20:Y0 + half + 20, X0 - half - 20:X0 + half + 20]
k = np.ones(3) / 3
zs = np.apply_along_axis(lambda v: np.convolve(v, k, 'same'), 0, np.apply_along_axis(lambda v: np.convolve(v, k, 'same'), 1, z))
gy, gx = np.gradient(zs, 5.0)
slope = np.degrees(np.arctan(np.hypot(gx, gy)))


def pool(a, r):
    out = a.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= r * r:
                out = np.maximum(out, np.roll(np.roll(a, dy, 0), dx, 1))
    return out


calm = pool(slope, 6)
steep = -pool(-slope, 1)                     # the gentlest slope within 5 m
best = None
rows, cols = np.mgrid[40:2 * half, 40:2 * half]
for a in np.radians(np.arange(0, 360, 15)):
    for d in (22, 26, 30):
        i, j = (rows + d * np.sin(a)).astype(int), (cols + d * np.cos(a)).astype(int)
        score = np.where(calm[rows, cols] < 6.5, steep[i, j] - calm[rows, cols], -99)
        m = np.unravel_index(score.argmax(), score.shape)
        if best is None or score[m] > best[0]:
            r, c = rows[m], cols[m]
            best = (float(score[m]), int(r), int(c), int(i[m]), int(j[m]), float(steep[i[m], j[m]]), float(calm[r, c]))
print('landing', best)
_, r, c, i, j, _, _ = best
row, col = Y0 - half - 20 + r, X0 - half - 20 + c
cx, cy = sx + (col + 0.5) * sc, sy - (row + 0.5) * sc
rho = np.hypot(cx, cy)
u = -np.array([cx, cy]) / rho                # downrange: toward the pole
v = np.array([u[1], -u[0]])                  # to the right of the flight path, seen from above
lat = -90 + np.degrees(2 * np.arctan(rho / (2 * R)))
lon = np.degrees(np.arctan2(cx, cy))
# Height of the Sun for that bearing. North lies behind the approach, so its bearing is 180 degrees off.
SUN_ELEVATION = float(-(90 + lat) * np.cos(np.radians(SUN_AZIMUTH)) - SUN_DECLINATION)
ax, ay = (j - c) * sc, -(i - r) * sc
aim = [float(ax * u[0] + ay * u[1]), float(ax * v[0] + ay * v[1])]


phi, lam = np.radians(lat), np.radians(lon)
UP = np.array([np.cos(phi) * np.cos(lam), np.cos(phi) * np.sin(lam), np.sin(phi)])
AHEAD = np.array([np.sin(phi) * np.cos(lam), np.sin(phi) * np.sin(lam), -np.cos(phi)])
RIGHT = np.cross(AHEAD, UP)


def geo(x, z):
    """Latitude and longitude, in radians, of a point given as arc lengths ahead and to the right."""
    d = np.maximum(np.hypot(x, z), 1e-6)
    a = d / R
    s = np.sin(a) / d
    p = [np.cos(a) * UP[i] + s * (x * AHEAD[i] + z * RIGHT[i]) for i in range(3)]
    return np.arcsin(np.clip(p[2], -1, 1)), np.arctan2(p[1], p[0])


def stereo(x, z):
    """Approach frame to polar stereographic metres."""
    la, lo = geo(x, z)
    q = 2 * R * np.tan((np.pi / 2 + la) / 2)
    return q * np.sin(lo), q * np.cos(lo)


def wide_h(x, z):
    la, lo = geo(x, z)
    far = bilinear(globe, (90 - np.degrees(la)) * 16 - 0.5, (np.degrees(lo) % 360) * 16 - 0.5)
    q = 2 * R * np.tan((np.pi / 2 + la) / 2)
    near = bilinear(wide, (wy - q * np.cos(lo)) / wc - 0.5, (q * np.sin(lo) - wx) / wc - 0.5)
    w = np.clip((295_000 - q) / 20_000, 0, 1)
    return near * w + far * (1 - w)


def site_h(x, z):
    px, py = stereo(x, z)
    return bilinear(site, (sy - py) / sc - 0.5, (px - sx) / sc - 0.5)


def inside(x, z):
    px, py = stereo(x, z)
    d = np.minimum(np.minimum(px - sx, sx + 16000 - px), np.minimum(sy - py, py - sy + 16000))
    return np.clip(d / 700.0, 0, 1)


base = float(site_h(np.array([0.0]), np.array([0.0]))[0])
bias = float(np.median(site_h(*(np.random.default_rng(1).uniform(-1500, 1500, (2, 4000)))) - wide_h(*(np.random.default_rng(1).uniform(-1500, 1500, (2, 4000))))))
print('lat', lat, 'lon', lon, 'base', base, 'site minus wide', bias)

rng = np.random.default_rng(7)
count = 5200
rad = 1.1 * rng.uniform(0, 1, count) ** (-1 / 2.1)
rad = np.minimum(rad, 7)
small = np.stack([rng.uniform(-1280, 1280, count), rng.uniform(-1280, 1280, count), rad, rng.uniform(0.35, 1, count)], 1)
small = small[(np.hypot(small[:, 0], small[:, 1]) > 16 + small[:, 2] * 2)]


def craters(x, z):
    out = np.zeros_like(x)
    x0, z0, cell = x[0, 0], z[0, 0], x[0, 1] - x[0, 0]
    for px, pz, rr, fresh in small:
        a = int((pz - 2.2 * rr - z0) / cell)
        b = int((pz + 2.2 * rr - z0) / cell) + 2
        p = int((px - 2.2 * rr - x0) / cell)
        q = int((px + 2.2 * rr - x0) / cell) + 2
        a, p = max(a, 0), max(p, 0)
        if a >= b or p >= q:
            continue
        d = np.hypot(x[a:b, p:q] - px, z[a:b, p:q] - pz) / rr
        out[a:b, p:q] += rr * fresh * np.where(d < 1, 0.32 * (d * d - 1) + 0.06, 0.06 * np.exp(-(d - 1) * 3.5))
    return out


tiles = []
for n, cell in enumerate(CELLS):
    g = (np.arange(N) - N / 2) * cell
    x, z = np.meshgrid(g, g)
    h = wide_h(x, z) + bias
    if cell < 100:
        w = inside(x, z)
        h = h * (1 - w) + site_h(x, z) * w
    h -= base
    if n == 0:
        edge = np.clip((1280 - np.maximum(abs(x), abs(z))) / 200, 0, 1)
        h = h + craters(x, z) * edge
    tiles.append(h)

for n in range(4):
    # Blend each tile's rim into the next coarser one, so the surface has no steps.
    g = (np.arange(N) - N / 2) * CELLS[n]
    x, z = np.meshgrid(g, g)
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
sx_, sz_ = np.cos(az), np.sin(az)


def sunlight(n):
    """Share of the Sun's disc above the horizon, marched toward the Sun over the curved Moon."""
    cell = CELLS[n]
    x, z = np.meshgrid((np.arange(0, N, 2) - N / 2) * cell, (np.arange(0, N, 2) - N / 2) * cell)
    h = tiles[n][::2, ::2]
    horizon = np.full_like(h, -9.0)
    d = 1.5 * cell
    while d < 160_000:
        horizon = np.maximum(horizon, (height(x + sx_ * d, z + sz_ * d) - h - d * d / (2 * R)) / d)
        d *= 1.09
    lit = np.clip((SUN_ELEVATION - np.degrees(np.arctan(horizon))) / 0.53 + 0.5, 0, 1)
    r, c = np.mgrid[0:N, 0:N] / 2
    return bilinear(lit, r, c)


with ThreadPoolExecutor(4) as jobs:
    light = list(jobs.map(sunlight, range(5)))

os.makedirs(OUT, exist_ok=True)
levels = []
for n, cell in enumerate(CELLS):
    h, lit = tiles[n], light[n]
    mask = np.round(lit * 255).astype(np.uint8)
    lo, hi = float(h.min()), float(h.max())
    q = np.round((h - lo) / (hi - lo) * 65535).astype(np.int64)
    # Row deltas compress far better than raw heights.
    dq = np.diff(q, axis=1, prepend=0) & 0xFFFF
    data = np.concatenate([(dq & 255).astype(np.uint8).ravel(), (dq >> 8).astype(np.uint8).ravel(), mask.ravel()]).tobytes()
    comp = zlib.compress(data, 6)
    with open(os.path.join(OUT, f'mouton_{n}.bin'), 'wb') as f:
        f.write(comp)
    levels.append({'file': f'mouton_{n}.bin', 'cell': cell, 'min': round(lo, 3), 'max': round(hi, 3)})
    print(n, 'height', round(lo), round(hi), 'lit %.2f' % lit.mean(), 'centre lit %.2f' % lit[N // 2 - 8:N // 2 + 8, N // 2 - 8:N // 2 + 8].mean(), len(comp) // 1024, 'KB')

earth = np.array([u[1], v[1]])
meta = {
    'size': N, 'levels': levels, 'latitude': round(float(lat), 3), 'longitude': round(float(lon), 3), 'elevation': round(base),
    'aim': [round(a, 1) for a in aim], 'sun': {'elevation': round(SUN_ELEVATION, 2), 'azimuth': SUN_AZIMUTH},
    'earth': {'elevation': round(float((90 + lat) * np.cos(np.radians(lon))), 2), 'azimuth': round(float(np.degrees(np.arctan2(earth[1], earth[0]))), 1)},
}
with open(os.path.join(OUT, 'mouton.json'), 'w', newline='\n') as f:
    json.dump(meta, f, indent=1)
    f.write('\n')
print(json.dumps(meta))
