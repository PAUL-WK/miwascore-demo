"""Clean raw per-scene values and harmonise them to months, weeks or single scenes."""
import numpy as np
import pandas as pd

PERIODS = ('month', 'week', 'scene')
STATS = ('mean', 'median', 'max')


def clean_scenes(scenes, min_clear_fraction=0.7):
    """Keep scenes where most of the field was clear; one row per field per day."""
    if scenes.empty:
        return scenes.assign(clear_fraction=pd.Series(dtype=float))
    df = scenes.copy()
    df['gid'] = df['gid'].astype(int)
    df['date'] = pd.to_datetime(df['date'])
    df['clear_fraction'] = df['clear_pixels'] / df['field_pixels'].replace(0, np.nan)
    df = df[df['clear_fraction'] >= min_clear_fraction]
    # two satellite tiles can cover a field on the same day: keep the fuller one
    df = (df.sort_values('clear_pixels', ascending=False)
            .drop_duplicates(['gid', 'date'])
            .sort_values(['gid', 'date']))
    return df.reset_index(drop=True)


def period_start(dates, period):
    if period == 'month':
        return dates.dt.to_period('M').dt.start_time
    if period == 'week':  # weeks start on Monday
        return (dates - pd.to_timedelta(dates.dt.weekday, unit='D')).dt.normalize()
    return dates.dt.normalize()


def harmonize(scenes, indices, period='month', stat='mean'):
    """Return gid, period_start, n_scenes, clear_fraction, <indices...>."""
    if period not in PERIODS:
        raise ValueError(f'Unknown period: {period}')
    if stat not in STATS:
        raise ValueError(f'Unknown statistic: {stat}')
    cols = ['gid', 'period_start', 'n_scenes', 'clear_fraction', *indices]
    if scenes.empty:
        return pd.DataFrame(columns=cols)
    df = scenes.copy()
    df['period_start'] = period_start(df['date'], period)
    g = df.groupby(['gid', 'period_start'])
    out = g[indices].agg(stat)
    out['n_scenes'] = g.size()
    out['clear_fraction'] = g['clear_fraction'].mean()
    return out.reset_index()[cols]


def all_periods(start, end, period):
    """Every period start between start and end (empty for 'scene')."""
    s, e = pd.Timestamp(start), pd.Timestamp(end)
    if period == 'month':
        return list(pd.date_range(s.to_period('M').start_time, e - pd.Timedelta(days=1), freq='MS'))
    if period == 'week':
        return list(pd.date_range(s - pd.Timedelta(days=s.weekday()), e - pd.Timedelta(days=1), freq='7D'))
    return []
