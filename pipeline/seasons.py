"""Harvests, seasons and expected harvest windows for sugarcane, from NDRE.

Logic:
  * A weekly NDRE series is built per field (weekly median, short gaps filled,
    lightly smoothed). Weekly is used here even when the run reports monthly
    means: a cut-and-regrow dip lasts 3-6 weeks and a monthly mean blurs it.
  * A harvest is a sharp drop to low NDRE after a long, unbroken high canopy.
    Only cane holds a full canopy for months; maize or beans hold it for weeks.
  * The recorded plant/ratoon date is checked: plant crop = bare soil at the
    date then a long canopy; ratoon = a harvest just before the date.
  * Seasons run from the recorded date to each later harvest. The current
    season's age gives the expected harvest window.
"""
import numpy as np
import pandas as pd

WEEK = pd.Timedelta(weeks=1)

# NDRE thresholds - starting values, check them on fields with known dates
HIGH = 0.30      # closed cane canopy (lower bound)
LOW = 0.20       # after harvest / stubble (upper bound)
BARE = 0.16      # bare soil at planting
MIN_DROP = 0.10  # smallest drop that counts as a harvest
GAP = HIGH - LOW

MAX_GAP_WEEKS = 6        # fill gaps up to this many weeks
MIN_CANOPY_RUN = 14      # weeks of unbroken canopy that only cane shows
MIN_GAP_WEEKS = 30       # two harvests can't be closer than ~7 months
DATE_TOL_WEEKS = 8       # tolerance when matching the recorded date

PLANT_MONTHS = (18, 20, 24)   # earliest, typical, latest harvest age
RATOON_MONTHS = (14, 17, 20)


def longest_run(mask):
    best = cur = 0
    for m in mask:
        cur = cur + 1 if m else 0
        best = max(best, cur)
    return best


def weekly_series(scenes, start, end, col='ndre'):
    weeks = pd.date_range(pd.Timestamp(start).to_period('W-SUN').start_time,
                          pd.Timestamp(end).to_period('W-SUN').start_time, freq='W-MON')
    s = scenes.set_index('date')[col]
    weekly = s.resample('W-MON', label='left', closed='left').median().reindex(weeks)
    filled = weekly.interpolate(limit=MAX_GAP_WEEKS, limit_area='inside')
    detect = filled.rolling(3, center=True, min_periods=1).median()
    detect[filled.isna()] = np.nan
    smooth = detect.rolling(3, center=True, min_periods=1).mean()
    smooth[filled.isna()] = np.nan
    return pd.DataFrame({'weekly': weekly, 'detect': detect, 'smooth': smooth})


def detect_harvests(ws, raw):
    vals, wk, idx = ws['detect'].values, ws['weekly'].values, ws.index
    canopy = vals >= HIGH - GAP / 3
    events, last_t = [], -10**6
    for t in range(len(vals)):
        pair = [x for x in (vals[t], wk[t]) if not np.isnan(x)]
        if not pair:
            continue
        v = min(pair)
        if v > LOW or t - last_t < MIN_GAP_WEEKS:
            continue
        lo = max(0, t - 10)
        window = vals[lo:t]
        if window.size == 0 or np.all(np.isnan(window)):
            continue
        hi = np.nanmax(window)
        if hi < HIGH or hi - v < MIN_DROP:
            continue
        if longest_run(canopy[max(0, t - 40):t]) < MIN_CANOPY_RUN:
            continue
        hi_i = lo + int(np.nanargmax(window))
        r = raw[(raw.index >= idx[hi_i] - 2 * WEEK) & (raw.index <= idx[t] + 2 * WEEK)]
        before, after = r[r >= LOW + 2 * GAP / 3], r[r <= LOW + GAP / 3]
        w0 = before.index.max() if len(before) else idx[hi_i]
        after = after[after.index >= w0]
        w1 = after.index.min() if len(after) else idx[t] + WEEK
        if w1 < w0:
            w0, w1 = idx[hi_i], idx[t] + WEEK
        tail = vals[t:min(len(vals), t + 6)]
        events.append({
            'harvest_date': (w0 + (w1 - w0) / 2).normalize(),
            'window_start': w0.normalize(), 'window_end': w1.normalize(),
            'window_days': int((w1 - w0).days),
            'ndre_before': round(float(hi), 4),
            'ndre_after': round(float(np.nanmin(tail)), 4) if np.any(~np.isnan(tail)) else None,
        })
        last_t = t
    return events


def cycle_number(text):
    t = str(text or '').upper().strip()
    if t.startswith('PLANT'):
        return 0
    if t.startswith('RATOON'):
        try:
            return int(t.split()[-1])
        except ValueError:
            return None
    return None


def cycle_label(n):
    if n is None:
        return None
    return 'PLANT CROP' if n == 0 else f'RATOON {n}'


def check_date(ws, raw, d, cyc, harvests, today):
    if d is None or pd.isna(d):
        return 'no date'
    tol = DATE_TOL_WEEKS * WEEK
    near = raw[(raw.index >= d - tol) & (raw.index <= d + tol)]
    det, sm = ws['detect'], ws['smooth']
    if cyc == 0:
        if len(near) < 2:
            return 'no data'
        bare = det[(det.index >= d - tol) & (det.index <= d + tol)].min() <= BARE
        after = sm[(sm.index >= d + 8 * WEEK) & (sm.index <= d + 78 * WEEK)]
        grows = longest_run((after >= HIGH - GAP / 3).fillna(False).values) >= MIN_CANOPY_RUN
        young = today < d + 36 * WEEK
        if bare and (grows or young):
            return 'match'
        return 'partial' if (bare or grows) else 'mismatch'
    for h in harvests:
        if d - (DATE_TOL_WEEKS + 2) * WEEK <= h['harvest_date'] <= d + 4 * WEEK:
            return 'match'
    if len(near) < 2:
        return 'no data'
    low_near = det[(det.index >= d - tol) & (det.index <= d + tol)].min() <= LOW
    return 'partial' if low_near else 'mismatch'


def analyse_field(scenes, plant_date, crop_cycle, start, end, today=None):
    """scenes: one field's cleaned scenes with 'date' and 'ndre'.

    Returns (status dict, list of harvest dicts, list of season dicts).
    """
    today = pd.Timestamp(today or pd.Timestamp.today()).normalize()
    today = min(today, pd.Timestamp(end))
    d = pd.Timestamp(plant_date) if plant_date else None
    cyc = cycle_number(crop_cycle)

    if scenes.empty:
        return {'date_check': 'no data', 'cane_confidence': 'low', 'stage': 'not cane-like',
                'harvests_detected': 0, 'harvests_after_record': 0}, [], []

    ws = weekly_series(scenes, start, end)
    raw = scenes.set_index('date')['ndre'].dropna()
    harvests = detect_harvests(ws, raw)
    date_check = check_date(ws, raw, d, cyc, harvests, today)

    later = [h for h in harvests if d is not None and h['harvest_date'] > d + 26 * WEEK]
    season_starts = ([d] if d is not None else []) + [h['harvest_date'] for h in later]
    cur_start = season_starts[-1] if season_starts else None

    stage, exp = 'unknown', (None, None, None)
    if cur_start is not None and cyc is not None:
        n_now = cyc + len(later)
        mn, ty, mx = PLANT_MONTHS if n_now == 0 else RATOON_MONTHS
        exp = tuple((cur_start + pd.DateOffset(months=m)).normalize() for m in (mn, ty, mx))
        stage = 'growing' if today < exp[0] else ('harvest due' if today <= exp[2] else 'overdue')

    season_rows = []
    for i, s0 in enumerate(season_starts):
        s1 = season_starts[i + 1] if i + 1 < len(season_starts) else None
        seg = ws['smooth'][(ws.index >= s0) & (ws.index < (s1 if s1 is not None else today))]
        season_rows.append({
            'season_no': i + 1,
            'crop_cycle': cycle_label(cyc + i) if cyc is not None else None,
            'start_date': s0.normalize(),
            'end_date': s1.normalize() if s1 is not None else None,
            'status': 'harvested' if s1 is not None else 'current',
            'length_months': round(((s1 if s1 is not None else today) - s0).days / 30.44, 1),
            'peak_ndre': round(float(seg.max()), 4) if seg.notna().any() else None,
            'weeks_full_canopy': int((seg >= HIGH).sum()),
        })

    plateau = longest_run((ws['smooth'] >= HIGH - GAP / 3).fillna(False).values)
    young = d is not None and (today - d).days < 240
    if plateau >= 20 and (date_check == 'match' or harvests):
        conf = 'high'
    elif plateau >= MIN_CANOPY_RUN or (young and date_check in ('match', 'partial')):
        conf = 'medium'
    else:
        conf = 'low'
    if conf == 'low':
        stage = 'not cane-like'

    summary = {
        'date_check': date_check,
        'harvests_detected': len(harvests),
        'harvests_after_record': len(later),
        'cycle_now': cycle_label(cyc + len(later)) if cyc is not None else None,
        'current_season_start': cur_start,
        'current_age_months': round((today - cur_start).days / 30.44, 1) if cur_start is not None else None,
        'stage': stage,
        'expected_harvest_from': exp[0],
        'expected_harvest_typical': exp[1],
        'expected_harvest_to': exp[2],
        'cane_confidence': conf,
        'longest_canopy_weeks': plateau,
    }
    return summary, harvests, season_rows
