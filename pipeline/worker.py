"""Process queued satellite index runs.

    python -m pipeline.worker            # process every QUEUED run, then exit
    python -m pipeline.worker --max-runs 1

Environment:
    SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   where runs and results live
    GEE_SERVICE_ACCOUNT_JSON                  service-account key (JSON text)
    GEE_PROJECT                               Earth Engine cloud project id

For a test without Earth Engine, pass --scenes-csv with per-scene values
(columns: field_id or field_code, date, <indices>, clear_pixels, field_pixels).
"""
import argparse
import logging
import os
import sys
from datetime import datetime, timezone

import pandas as pd

from . import seasons
from .aggregate import aggregate, all_periods, clean_scenes
from .indices import validate

log = logging.getLogger('pipeline')


def _now():
    return datetime.now(timezone.utc).isoformat()


def build_results(run, fields, scenes, today=None):
    """Turn cleaned per-scene values into rows for sat_values, sat_harvests and sat_field_summary."""
    indices = list(run['indices_used'])
    agg = aggregate(scenes, indices, run['aggregation'])
    periods = all_periods(run['start_date'], run['end_date'], run['aggregation'])

    values = []
    for r in agg.itertuples(index=False):
        values.append({
            'run_id': run['id'], 'field_id': r.field_id,
            'period_start': r.period_start, 'n_scenes': int(r.n_scenes),
            'clear_fraction': round(float(r.clear_fraction), 3),
            'values': {ix: (None if pd.isna(getattr(r, ix)) else round(float(getattr(r, ix)), 4)) for ix in indices},
        })

    by_field_agg = {fid: g for fid, g in agg.groupby('field_id')}
    by_field_scn = {fid: g for fid, g in scenes.groupby('field_id')} if not scenes.empty else {}
    harvest_rows, summary_rows = [], []

    for f in fields:
        fid = f['id']
        fa = by_field_agg.get(fid)
        row = {
            'run_id': run['id'], 'field_id': fid,
            'periods_with_data': 0 if fa is None else int(len(fa)),
            'periods_total': len(periods) if periods else (0 if fa is None else int(len(fa))),
            'latest': None,
        }
        if fa is not None and len(fa):
            last = fa.sort_values('period_start').iloc[-1]
            row['latest'] = {'period_start': last['period_start'],
                             **{ix: (None if pd.isna(last[ix]) else round(float(last[ix]), 4)) for ix in indices}}
        if run['detect_seasons']:
            fs = by_field_scn.get(fid, pd.DataFrame(columns=['date', 'NDRE']))
            summ, harvests = seasons.analyse_field(fs, f.get('plant_date'), f.get('crop_cycle'),
                                                   run['start_date'], run['end_date'], today=today)
            row.update(summ)
            for h in harvests:
                harvest_rows.append({'run_id': run['id'], 'field_id': fid, **h})
        summary_rows.append(row)

    return values, harvest_rows, summary_rows


def process_run(store, run, ee=None, scenes_csv=None, today=None):
    run_id = run['id']
    log.info('Run %s: %s, %s to %s, %s', run.get('run_no'), run['indices'], run['start_date'],
             run['end_date'], run['aggregation'])
    try:
        indices = validate(run['indices'])
        if run['detect_seasons'] and 'NDRE' not in indices:
            indices.append('NDRE')          # harvest detection needs NDRE
        run['indices_used'] = indices

        fields = store.get_fields(run['field_set_id'])
        if not fields:
            raise ValueError('The field set has no fields.')
        store.update_run(run_id, progress=5, message=f'Reading Sentinel-2 for {len(fields)} fields')

        if scenes_csv:
            scenes = pd.read_csv(scenes_csv)
            if 'field_code' in scenes.columns and 'field_id' not in scenes.columns:
                code_to_id = {str(f['field_code']): f['id'] for f in fields}
                scenes['field_id'] = scenes['field_code'].astype(str).map(code_to_id)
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
        store.update_run(run_id, progress=80, message=f'{len(scenes)} clear field-scenes of {raw_count}. Aggregating')

        values, harvests, summaries = build_results(run, fields, scenes, today=today)
        if store.is_cancelled(run_id):
            raise InterruptedError('Run was cancelled')

        store.clear_results(run_id)
        n = store.insert('sat_values', values)
        store.insert('sat_harvests', harvests)
        store.insert('sat_field_summary', summaries)

        n_scene_dates = int(scenes['date'].nunique()) if len(scenes) else 0
        store.update_run(run_id, status='DONE', progress=100, finished_at=_now(),
                         scenes_used=n_scene_dates, rows_saved=n,
                         message=f'{len(fields)} fields, {n} values, {len(harvests)} harvests found')
        log.info('Run %s done: %d values', run.get('run_no'), n)
    except InterruptedError as e:
        store.update_run(run_id, status='CANCELLED', finished_at=_now(), message=str(e))
    except Exception as e:  # keep the worker alive for the next run
        log.exception('Run %s failed', run.get('run_no'))
        store.update_run(run_id, status='FAILED', finished_at=_now(), message=f'{type(e).__name__}: {e}'[:500])


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--max-runs', type=int, default=20)
    p.add_argument('--scenes-csv', help='use this CSV of per-scene values instead of Earth Engine')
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
