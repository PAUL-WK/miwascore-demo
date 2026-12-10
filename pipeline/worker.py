"""Process queued satellite index runs.

    python -m pipeline.worker            # process every QUEUED run, then exit
    python -m pipeline.worker --max-runs 1

For each run it fills, in order:
    indices             raw values, one row per field per clear scene
    indices_harmonized  the run's period (month / week / scene) and statistic (mean / median / max)
    harvest_events, crop_seasons, field_status   (when harvest and season detection is on)

Environment:
    SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   where layers, runs and results live
    GEE_SERVICE_ACCOUNT_JSON                  service-account key (JSON text)
    GEE_PROJECT                               Earth Engine cloud project id

For a test without Earth Engine, pass --scenes-csv with raw per-scene values
(columns: gid or field_code, date, <index columns>, clear_pixels, field_pixels).
"""
import argparse
import logging
import os
import sys
from datetime import datetime, timezone

import pandas as pd

from . import seasons
from .aggregate import all_periods, clean_scenes, harmonize
from .indices import validate

log = logging.getLogger('pipeline')


def _now():
    return datetime.now(timezone.utc).isoformat()


def _num(v, d=4):
    return None if v is None or pd.isna(v) else round(float(v), d)


def build_results(run, fields, scenes, today=None):
    """Rows for indices, indices_harmonized, harvest_events, crop_seasons and field_status."""
    indices = list(run['indices_used'])
    base = {'run_id': run['id'], 'layer_id': run['layer_id']}

    raw = [{**base, 'gid': int(r.gid), 'scene_date': r.date, 'satellite': getattr(r, 'satellite', None),
            'clear_pixels': int(r.clear_pixels), 'field_pixels': int(r.field_pixels),
            'clear_fraction': _num(r.clear_fraction, 3), **{ix: _num(getattr(r, ix)) for ix in indices}}
           for r in scenes.itertuples(index=False)]

    harm = harmonize(scenes, indices, run['period'], run['stat'])
    harmonized = [{**base, 'gid': int(r.gid), 'period': run['period'], 'stat': run['stat'],
                   'period_start': r.period_start, 'n_scenes': int(r.n_scenes),
                   'clear_fraction': _num(r.clear_fraction, 3), **{ix: _num(getattr(r, ix)) for ix in indices}}
                  for r in harm.itertuples(index=False)]

    periods = all_periods(run['start_date'], run['end_date'], run['period'])
    by_gid_h = {g: d for g, d in harm.groupby('gid')}
    by_gid_s = {g: d for g, d in scenes.groupby('gid')} if not scenes.empty else {}
    harvests, season_rows, status = [], [], []

    for f in fields:
        gid = int(f['gid'])
        fh = by_gid_h.get(gid)
        row = {**base, 'gid': gid, 'plot_no': f.get('plot_no'), 'field_code': f.get('field_code'),
               'recorded_plant_date': f.get('plant_date'), 'recorded_cycle': f.get('crop_cycle'),
               'area_ha': f.get('area_ha'),
               'periods_with_data': 0 if fh is None else int(len(fh)),
               'periods_total': len(periods) if periods else (0 if fh is None else int(len(fh))),
               'latest_period': None, 'latest': None}
        if fh is not None and len(fh):
            last = fh.sort_values('period_start').iloc[-1]
            row['latest_period'] = last['period_start']
            row['latest'] = {ix: _num(last[ix]) for ix in indices}
        if run['detect_seasons']:
            fs = by_gid_s.get(gid, pd.DataFrame(columns=['date', 'ndre']))
            summ, hv, ss = seasons.analyse_field(fs, f.get('plant_date'), f.get('crop_cycle'),
                                                 run['start_date'], run['end_date'], today=today)
            row.update(summ)
            extra = {**base, 'gid': gid, 'plot_no': f.get('plot_no'), 'field_code': f.get('field_code')}
            harvests += [{**extra, **h} for h in hv]
            season_rows += [{**extra, **s} for s in ss]
        status.append(row)

    return raw, harmonized, harvests, season_rows, status


def process_run(store, run, ee=None, scenes_csv=None, today=None):
    run_id = run['id']
    log.info('Run %s: %s, %s to %s, %s %s', run.get('run_no'), run['indices'], run['start_date'],
             run['end_date'], run['period'], run['stat'])
    try:
        indices = validate(run['indices'])
        if run['detect_seasons'] and 'ndre' not in indices:
            indices.append('ndre')          # harvest detection needs NDRE
        run['indices_used'] = indices

        fields = store.get_fields(run['layer_id'])
        if run.get('feature_gids'):   # a run on chosen rows only, e.g. polygons just added
            wanted = {int(g) for g in run['feature_gids']}
            fields = [f for f in fields if int(f['gid']) in wanted]
        if not fields:
            raise ValueError('The layer has no fields.' if not run.get('feature_gids')
                             else 'None of the chosen features are in the layer any more.')
        store.update_run(run_id, progress=5, message=f'Reading Sentinel-2 for {len(fields)} fields')

        if scenes_csv:
            scenes = pd.read_csv(scenes_csv)
            if 'field_code' in scenes.columns and 'gid' not in scenes.columns:
                code_to_gid = {str(f['field_code']): int(f['gid']) for f in fields}
                scenes['gid'] = scenes['field_code'].astype(str).map(code_to_gid)
                scenes = scenes.dropna(subset=['gid'])
            scenes['date'] = pd.to_datetime(scenes['date'])
            scenes = scenes[(scenes['date'] >= run['start_date']) & (scenes['date'] < run['end_date'])]
        else:
            from .gee_extract import extract_scenes
            scenes = extract_scenes(
                ee, fields, indices, run['start_date'], run['end_date'],
                cloud_threshold=float(run['cloud_threshold']),
                on_progress=lambda p: store.update_run(run_id, progress=5 + int(70 * p)),
                should_stop=lambda: store.is_cancelled(run_id))

        raw_count = len(scenes)
        scenes = clean_scenes(scenes, float(run['min_clear_fraction']))
        store.update_run(run_id, progress=80, message=f'{len(scenes)} clear field-scenes of {raw_count}. Saving')

        raw, harmonized, harvests, season_rows, status = build_results(run, fields, scenes, today=today)
        if store.is_cancelled(run_id):
            raise InterruptedError('Run was cancelled')

        store.clear_results(run_id)
        store.insert('indices', raw)
        n = store.insert('indices_harmonized', harmonized)
        store.insert('harvest_events', harvests)
        store.insert('crop_seasons', season_rows)
        store.insert('field_status', status)

        store.update_run(run_id, status='DONE', progress=100, finished_at=_now(),
                         scenes_used=int(scenes['date'].nunique()) if len(scenes) else 0, rows_saved=n,
                         message=f'{len(fields)} fields, {len(raw)} scene values, {n} {run["period"]} values, '
                                 f'{len(harvests)} harvests found')
        log.info('Run %s done', run.get('run_no'))
    except InterruptedError as e:
        store.update_run(run_id, status='CANCELLED', finished_at=_now(), message=str(e))
    except Exception as e:  # keep the worker alive for the next run
        log.exception('Run %s failed', run.get('run_no'))
        store.update_run(run_id, status='FAILED', finished_at=_now(), message=f'{type(e).__name__}: {e}'[:500])


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--max-runs', type=int, default=20)
    p.add_argument('--scenes-csv', help='use this CSV of raw per-scene values instead of Earth Engine')
    a = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')

    url, key = os.environ.get('SUPABASE_URL'), os.environ.get('SUPABASE_SERVICE_ROLE_KEY')
    if not url or not key:
        log.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.')
        return 1
    from .store import Store
    store = Store(url, key)

    ee = None
    for _ in range(a.max_runs):
        run = store.claim_next_run()
        if not run:
            break
        if ee is None and not a.scenes_csv:
            sa = os.environ.get('GEE_SERVICE_ACCOUNT_JSON')
            if not sa:
                store.update_run(run['id'], status='FAILED', finished_at=_now(),
                                 message='GEE_SERVICE_ACCOUNT_JSON is not set on the worker')
                return 1
            from .gee_extract import init_ee
            ee = init_ee(sa, os.environ.get('GEE_PROJECT'))
        process_run(store, run, ee=ee, scenes_csv=a.scenes_csv)
    else:
        log.info('Stopped after %d runs; the rest wait for the next schedule.', a.max_runs)
    log.info('No more queued runs.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
