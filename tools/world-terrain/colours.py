"""Shrinks the global spacecraft mosaics published by USGS to 2048 x 1024 pictures (binary PPM, longitude -180 to 180).

Usage: python colours.py OUT_DIR [world ...]   (needs numpy and a network connection)
"""
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from geotiff import Tif

BASE = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/'
FILES = {
    'mars': 'Mars_Viking_ClrMosaic_global_925m.tif',
    'mercury': 'Mercury_MESSENGER_MDIS_Basemap_MD3Color_Mosaic_Global_665m.tif',
    'venus': 'Venus_Magellan_C3-MDIR_Colorized_Global_Mosaic_4641m.tif',
    'ceres': 'Ceres_Dawn_FC_DLR_global_20ppd_Oct2015.tif',
    'pluto': 'Pluto_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif',
}
W, H = 2048, 1024
for name in sys.argv[2:] or FILES:
    t = Tif(BASE + FILES[name])
    bands = (t.val(277) or (1,))[0]
    planar = (t.val(284) or (1,))[0] == 2
    assert t.comp == 1 and t.val(278)[0] == 1 and t.dt().itemsize == 1, (t.comp, t.val(278), t.dt())
    offsets = np.array(t.val(273))
    edge = np.linspace(0, t.w, W + 1).astype(int)

    def row(i):
        r = int((i + 0.5) * t.h / H)
        if planar:
            a = np.stack([np.frombuffer(t.get(int(offsets[b * t.h + r]), t.w), np.uint8) for b in range(bands)], 1)
        else:
            a = np.frombuffer(t.get(int(offsets[r]), t.w * bands), np.uint8).reshape(t.w, bands)
        return np.add.reduceat(a[:, :3].astype(np.float32), edge[:-1], axis=0) / np.diff(edge)[:, None]

    with ThreadPoolExecutor(16) as jobs:
        a = np.stack(list(jobs.map(row, range(H))))
    keys = t.val(34735)
    middle = t.val(34736)[keys[keys.index(3088) + 3]] if 3088 in keys else 0.0
    a = np.roll(a, int(round(middle / 360 * W)), axis=1)
    if a.shape[2] == 1:
        a = np.repeat(a, 3, axis=2)
    with open(os.path.join(sys.argv[1], name + '.ppm'), 'wb') as f:
        f.write(b'P6 %d %d 255\n' % (W, H) + np.clip(a, 0, 255).astype(np.uint8).tobytes())
    print(name, t.w, t.h, bands, 'planar', planar, 'middle', middle, 'mean', a.mean((0, 1)).round(), flush=True)
