"""Bakes one height map per world from the global elevation models published by USGS and NASA.

Usage: python globes.py LDEM_16.IMG OUT_DIR [world ...]   (needs numpy and a network connection)
Each map is 2048 x 1024, longitude -180 to 180 from left to right, north at the top. Sources: assets-src/SOURCES.md.
"""
import json
import os
import sys
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from geotiff import Tif

BASE = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/'
FILES = {
    'mars': 'Mars_MGS_MOLA_DEM_mosaic_global_463m.tif',
    'mercury': 'Mercury_Messenger_USGS_DEM_Global_665m_v2.tif',
    'venus': 'Venus_Magellan_Topography_Global_4641m_v02.tif',
    'ceres': 'Ceres_Dawn_FC_HAMO_DTM_DLR_Global_60ppd_Oct2016.tif',
    'pluto': 'Pluto_NewHorizons_Global_DEM_300m_Jul2017_16bit.tif',
}
STEP = {'moon': 6, 'mars': 8, 'mercury': 5, 'venus': 6, 'ceres': 6, 'pluto': 4}   # metres per unit
W, H = 2048, 1024


def shrink(rows, valid):
    """Averages whole source rows down to W columns, ignoring gaps."""
    n = rows.shape[1]
    edge = np.linspace(0, n, W + 1).astype(int)
    s = np.add.reduceat(np.where(valid, rows, 0), edge[:-1], axis=1).sum(0)
    c = np.add.reduceat(valid.astype(np.float64), edge[:-1], axis=1).sum(0)
    return np.where(c > 0, s / np.maximum(c, 1), np.nan)


def load(name, moon):
    if name == 'moon':
        a = np.fromfile(moon, '<i2').reshape(2880, 5760).astype(np.float64) * 0.5
        a = np.roll(a, 2880, axis=1)             # the file starts at longitude 0
        edge = np.linspace(0, 2880, H + 1).astype(int)
        return np.stack([shrink(a[edge[i]:edge[i + 1]], np.ones_like(a[edge[i]:edge[i + 1]], bool)) for i in range(H)])
    t = Tif(BASE + FILES[name])

    def row(i):
        picks = [int((i + f) * t.h / H) for f in (0.25, 0.75)]
        got = np.concatenate([np.frombuffer(t.get(o, t.w * 2), t.dt())[None] for o in offsets[picks]]).astype(np.float64)
        return shrink(got, got > -32768)

    offsets = np.array(t.val(273))
    with ThreadPoolExecutor(16) as jobs:
        a = np.stack(list(jobs.map(row, range(H))))
    keys = t.val(34735)
    middle = t.val(34736)[keys[keys.index(3088) + 3]] if 3088 in keys else 0.0
    return np.roll(a, int(round(middle / 360 * W)), axis=1)     # some maps are centred on longitude 180


def fill(a):
    """Closes gaps in the survey from their surroundings, coarse to fine."""
    hole = np.isnan(a)
    if not hole.any():
        return a, 0.0
    levels = [a]
    while levels[-1].shape[0] > 1:
        b = levels[-1]
        with np.errstate(invalid='ignore'):
            q = np.stack([b[0::2, 0::2], b[1::2, 0::2], b[0::2, 1::2], b[1::2, 1::2]])
            n = (~np.isnan(q)).sum(0)
            levels.append(np.where(n > 0, np.nansum(q, 0) / np.maximum(n, 1), np.nan))
    up = levels[-1]
    for b in reversed(levels[:-1]):
        up = np.kron(up, np.ones((2, 2)))[:b.shape[0], :b.shape[1]]
        for _ in range(3):
            up = (np.roll(up, 1, 1) + np.roll(up, -1, 1) + np.vstack([up[:1], up[:-1]]) + np.vstack([up[1:], up[-1:]])) / 4
        up = np.where(np.isnan(b), up, b)
    for _ in range(40):
        s = (np.roll(up, 1, 1) + np.roll(up, -1, 1) + np.vstack([up[:1], up[:-1]]) + np.vstack([up[1:], up[-1:]])) / 4
        up = np.where(hole, s, up)
    return up, float(hole.mean())


moon, out = sys.argv[1:3]
for name in sys.argv[3:] or ['moon', *FILES]:
    a, gaps = fill(load(name, moon))
    lo = float(np.floor(a.min()))
    q = np.round((a - lo) / STEP[name]).astype(np.int64)
    d = np.diff(q, axis=1, prepend=0) & 0xFFFF
    data = zlib.compress(np.concatenate([(d & 255).astype(np.uint8).ravel(), (d >> 8).astype(np.uint8).ravel()]).tobytes(), 9)
    with open(os.path.join(out, name + '.bin'), 'wb') as f:
        f.write(data)
    print(name, 'min', lo, 'max', round(a.max()), 'step', STEP[name], 'gaps %.1f%%' % (gaps * 100), len(data) // 1024, 'KB', flush=True)
