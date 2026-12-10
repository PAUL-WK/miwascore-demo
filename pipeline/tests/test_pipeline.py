import pandas as pd
import pytest

from pipeline import worker
from pipeline.aggregate import all_periods, clean_scenes, harmonize
from pipeline.indices import validate

from .synthetic import GID, TODAY, fields_rows, make_scenes

TABLES = ('indices', 'indices_harmonized', 'harvest_events', 'crop_seasons', 'field_status')


class FakeStore:
    """In-memory stand-in for the Supabase store."""

    def __init__(self, run):
        self.run = dict(run)
        self.tables = {t: [] for t in TABLES}

    def get_fields(self, layer_id):
        return fields_rows()

    def update_run(self, run_id, **f):
        self.run.update(f)

    def is_cancelled(self, run_id):
        return self.run['status'] == 'CANCELLED'

    def clear_results(self, run_id):
        for k in self.tables:
            self.tables[k] = []

    def insert(self, table, rows, batch=1000):
        self.tables[table].extend(rows)
        return len(rows)


def make_run(**kw):
    run = {'id': 'run-1', 'run_no': 1, 'layer_id': 'layer-1', 'indices': ['ndre', 'cire'],
           'start_date': '2022-07-01', 'end_date': '2026-12-10', 'period': 'month', 'stat': 'mean',
           'cloud_threshold': 0.6, 'min_clear_fraction': 0.7, 'detect_seasons': True, 'status': 'RUNNING'}
    run.update(kw)
    return run


def scenes_by_gid():
    s = make_scenes()
    s['gid'] = s['field_code'].map(GID)
    return clean_scenes(s.drop(columns='field_code'), 0.7)


@pytest.fixture
def scenes_csv(tmp_path):
    p = tmp_path / 'scenes.csv'
    make_scenes().to_csv(p, index=False)
    return str(p)


def test_monthly_mean_matches_hand_calculation():
    s = scenes_by_gid()
    m = harmonize(s, ['ndre', 'cire'], 'month', 'mean')
    a1 = m[m.gid == 1]
    month = a1.sort_values('n_scenes').iloc[-1].period_start
    a = s[(s.gid == 1) & (s.date.dt.to_period('M').dt.start_time == month)]
    row = a1[a1.period_start == month].iloc[0]
    assert len(a) >= 2
    assert row.ndre == pytest.approx(a.ndre.mean())
    assert row.n_scenes == len(a)


def test_other_harmonisations():
    s = scenes_by_gid()
    w = harmonize(s, ['ndre'], 'week', 'mean')
    assert (w.period_start.dt.weekday == 0).all()
    assert len(harmonize(s, ['ndre'], 'scene', 'mean')) == len(s)
    mx, mn = harmonize(s, ['ndre'], 'month', 'max'), harmonize(s, ['ndre'], 'month', 'mean')
    assert (mx.ndre >= mn.ndre - 1e-12).all()
    assert len(all_periods('2024-01-01', '2025-01-01', 'month')) == 12
    with pytest.raises(ValueError):
        harmonize(s, ['ndre'], 'year', 'mean')


def test_clean_drops_cloudy_and_duplicates():
    s = pd.DataFrame({'gid': [7, 7, 7], 'date': ['2024-01-01', '2024-01-01', '2024-01-06'],
                      'ndre': [0.3, 0.31, 0.2], 'clear_pixels': [300, 380, 100], 'field_pixels': [400, 400, 400]})
    c = clean_scenes(s, 0.7)
    assert len(c) == 1 and c.iloc[0].ndre == 0.31


def test_index_names():
    assert validate(['NDRE', 'cire', 'ndre']) == ['ndre', 'cire']
    with pytest.raises(ValueError):
        validate(['ndre', 'xyz'])


def test_full_run_fills_every_table(scenes_csv):
    store = FakeStore(make_run())
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'DONE', store.run.get('message')
    t = store.tables

    # raw: one row per field per clear scene, wide columns
    raw = t['indices']
    assert raw and {'scene_date', 'ndre', 'cire', 'clear_fraction', 'gid', 'layer_id'} <= set(raw[0])
    assert len({(r['gid'], str(r['scene_date'])) for r in raw}) == len(raw)

    # harmonised: monthly mean rows
    h = t['indices_harmonized']
    assert {r['period'] for r in h} == {'month'} and {r['stat'] for r in h} == {'mean'}
    assert all(pd.Timestamp(r['period_start']).day == 1 for r in h)
    assert store.run['rows_saved'] == len(h)

    # harvests near the true dates
    harv = pd.DataFrame(t['harvest_events'])
    truth = {'A': ['2024-02-20', '2025-08-01'], 'B': ['2025-02-10'], 'E': ['2023-11-01', '2025-05-10']}
    for code, dates in truth.items():
        found = sorted(harv[harv.field_code == code].harvest_date)
        assert len(found) == len(dates), (code, found)
        for f, d in zip(found, dates):
            assert abs((f - pd.Timestamp(d)).days) <= 21, (code, f, d)

    status = {r['field_code']: r for r in t['field_status']}
    assert status['C']['cane_confidence'] == 'low' and status['C']['stage'] == 'not cane-like'
    assert status['A']['cycle_now'] == 'RATOON 2'
    assert status['B']['cycle_now'] == 'RATOON 1'
    assert status['D']['stage'] == 'growing'
    for code in 'ABDE':
        assert status[code]['cane_confidence'] == 'high' and status[code]['date_check'] == 'match'
    assert status['A']['latest'] and set(status['A']['latest']) == {'ndre', 'cire'}
    assert status['A']['plot_no'] == 'PLT-000001'
    assert all(h['plot_no'] for h in t['harvest_events']) and all(s['plot_no'] for s in t['crop_seasons'])

    # seasons: A had RATOON 1 from the record, then RATOON 2 after the Aug 2025 harvest
    sa = [s for s in t['crop_seasons'] if s['field_code'] == 'A']
    assert [s['crop_cycle'] for s in sa] == ['RATOON 1', 'RATOON 2']
    assert sa[0]['status'] == 'harvested' and sa[1]['status'] == 'current'


def test_ndre_added_when_seasons_requested(scenes_csv):
    store = FakeStore(make_run(indices=['cire']))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'DONE'
    assert 'ndre' in store.tables['indices_harmonized'][0]


def test_without_seasons_only_values(scenes_csv):
    store = FakeStore(make_run(indices=['cire'], detect_seasons=False, period='week', stat='median'))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'DONE'
    assert store.tables['harvest_events'] == [] and store.tables['crop_seasons'] == []
    assert 'ndre' not in store.tables['indices_harmonized'][0]
    assert 'date_check' not in store.tables['field_status'][0]


def test_bad_run_marked_failed(scenes_csv):
    store = FakeStore(make_run(indices=['nope']))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'FAILED' and 'Unknown index' in store.run['message']


def test_cancelled_run(scenes_csv):
    store = FakeStore(make_run(status='CANCELLED'))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'CANCELLED'
    assert store.tables['indices'] == []


def test_run_on_chosen_features_only(scenes_csv):
    store = FakeStore(make_run(feature_gids=[2, 4]))   # fields B and D
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'DONE'
    assert {r['field_code'] for r in store.tables['field_status']} == {'B', 'D'}
    assert {r['gid'] for r in store.tables['indices']} == {2, 4}


def test_run_on_missing_features_fails(scenes_csv):
    store = FakeStore(make_run(feature_gids=[99]))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'FAILED' and 'chosen features' in store.run['message']
