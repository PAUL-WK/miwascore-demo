"""Clean per-scene values and aggregate them to months, weeks or single scenes."""
import numpy as np
import pandas as pd

AGGREGATIONS = {
    'monthly_mean':   ('MS', 'mean'),
    'monthly_median': ('MS', 'median'),
    'monthly_max':    ('MS', 'max'),
    'weekly_mean':    ('W', 'mean'),
    'scene':          (None, None),
}


def clean_scenes(scenes, min_clear_fraction=0.7):
    """Keep scenes where most of the field was clear; one row per field per day."""
    if scenes.empty:
        return scenes.assign(clear_fraction=pd.Series(dtype=float))
    df = scenes.copy()
    df['field_id'] = df['field_id'].astype(str)
    df['date'] = pd.to_datetime(df['date'])
    df['clear_fraction'] = df['clear_pixels'] / df['field_pixels'].replace(0, np.nan)
    df = df[df['clear_fraction'] >= min_clear_fraction]
    # two satellite tiles can cover a field on the same day: keep the fuller one
    df = (df.sort_values('clear_pixels', ascending=False)
            .drop_duplicates(['field_id', 'date'])
            .sort_values(['field_id', 'date']))
    return df.reset_index(drop=True)


def period_start(dates, aggregation):
    freq, _ = AGGREGATIONS[aggregation]
    if freq == 'MS':
        return dates.dt.to_period('M').dt.start_time
    if freq == 'W':  # weeks start on Monday
        return (dates - pd.to_timedelta(dates.dt.weekday, unit='D')).dt.normalize()
    return dates.dt.normalize()


def aggregate(scenes, indices, aggregation='monthly_mean'):
    """Return field_id, period_start, n_scenes, clear_fraction, <indices...>."""
    if aggregation not in AGGREGATIONS:
        raise ValueError(f'Unknown aggregation: {aggregation}')
    cols = ['field_id', 'period_start', 'n_scenes', 'clear_fraction', *indices]
    if scenes.empty:
        return pd.DataFrame(columns=cols)
    df = scenes.copy()
    df['period_start'] = period_start(df['date'], aggregation)
    _, how = AGGREGATIONS[aggregation]
    how = how or 'mean'
    g = df.groupby(['field_id', 'period_start'])
    out = g[indices].agg(how)
    out['n_scenes'] = g.size()
    out['clear_fraction'] = g['clear_fraction'].mean()
    return out.reset_index()[cols]


def all_periods(start, end, aggregation):
    """Every period start between start and end (empty list for 'scene')."""
    freq, _ = AGGREGATIONS[aggregation]
    s, e = pd.Timestamp(start), pd.Timestamp(end)
    if freq == 'MS':
        return list(pd.date_range(s.to_period('M').start_time, e - pd.Timedelta(days=1), freq='MS'))
    if freq == 'W':
        first = s - pd.Timedelta(days=s.weekday())
        return list(pd.date_range(first, e - pd.Timedelta(days=1), freq='7D'))
    return []
