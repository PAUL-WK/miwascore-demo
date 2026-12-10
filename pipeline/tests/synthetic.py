"""Synthetic per-scene NDRE / CIre for fields with known plantings and harvests."""
import numpy as np
import pandas as pd

TODAY = pd.Timestamp('2026-12-10')


def _cane(events, t):
    last = None
    for d, k in events:
        if t >= d:
            last = (d, k)
    if last is None:
        return 0.38 if events[0][1] == 'harvest' else 0.12
    d, k = last
    age = (t - d).days / 7
    if k == 'plant':
        return 0.10 + 0.29 * (1 - np.exp(-max(age - 4, 0) / 8))
    return 0.12 + 0.27 * (1 - np.exp(-max(age - 2, 0) / 6))


def _maize(t):
    v = 0.10
    for s in (75, 245):
        a = (t.dayofyear - s) / 7
        if 0 <= a <= 16:
            v = max(v, 0.10 + 0.22 * np.sin(np.pi * a / 16))
    return v


FIELDS = [
    # code, cycle, recorded date, true events (None = not cane)
    ('A', 'RATOON 1', '2024-03-01', [('2024-02-20', 'harvest'), ('2025-08-01', 'harvest')]),
    ('B', 'PLANT CROP', '2023-06-01', [('2023-06-01', 'plant'), ('2025-02-10', 'harvest')]),
    ('C', 'PLANT CROP', '2024-04-01', None),
    ('D', 'PLANT CROP', '2026-03-01', [('2026-03-01', 'plant')]),
    ('E', 'RATOON 2', '2025-05-15', [('2023-11-01', 'harvest'), ('2025-05-10', 'harvest')]),
]


def make_scenes(seed=1, start='2022-07-01', end=TODAY):
    rng = np.random.default_rng(seed)
    rows = []
    for code, _, _, ev in FIELDS:
        evp = [(pd.Timestamp(d), k) for d, k in ev] if ev else None
        for t in pd.date_range(start, end, freq='5D'):
            if rng.random() < 0.55:
                continue
            if code == 'E' and pd.Timestamp('2024-03-01') <= t <= pd.Timestamp('2024-06-30'):
                continue
            n = (_cane(evp, t) if evp else _maize(t)) + rng.normal(0, 0.02)
            c = 7 * n - 0.2 + rng.normal(0, 0.1)
            rows.append({'field_code': code, 'date': t, 'ndre': n, 'cire': c,
                         'clear_pixels': int(400 * rng.uniform(0.6, 1.0)), 'field_pixels': 400})
    return pd.DataFrame(rows)


def fields_rows():
    sq = {'type': 'Polygon', 'coordinates': [[[34.5, 0.3], [34.501, 0.3], [34.501, 0.301], [34.5, 0.301], [34.5, 0.3]]]}
    return [{'gid': i + 1, 'plot_no': f'PLT-{i + 1:06d}', 'field_code': c, 'crop_cycle': cyc, 'plant_date': d, 'area_ha': 1.2, 'geometry': sq}
            for i, (c, cyc, d, _) in enumerate(FIELDS)]


GID = {c: i + 1 for i, (c, *_rest) in enumerate(FIELDS)}
