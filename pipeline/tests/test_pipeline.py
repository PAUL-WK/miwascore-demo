import pandas as pd
import pytest

from pipeline import worker
from pipeline.aggregate import aggregate, all_periods, clean_scenes
from pipeline.indices import validate

from .synthetic import TODAY, fields_rows, make_scenes


class FakeStore:
    """In-memory stand-in for the Supabase store."""

    def __init__(self, run):
        self.run = dict(run)
        self.tables = {'sat_values': [], 'sat_harvests': [], 'sat_field_summary': []}

    def get_fields(self, field_set_id):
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
    run = {'id': 'run-1', 'run_no': 1, 'field_set_id': 'fs-1', 'indices': ['NDRE', 'CIre'],
           'start_date': '2022-07-01', 'end_date': '2026-12-10', 'aggregation': 'monthly_mean',
           'cloud_threshold': 0.6, 'min_clear_fraction': 0.7, 'detect_seasons': True, 'status': 'RUNNING'}
    run.update(kw)
    return run


@pytest.fixture
def scenes_csv(tmp_path):
    p = tmp_path / 'scenes.csv'
    make_scenes().to_csv(p, index=False)
    return str(p)


def test_monthly_mean_matches_hand_calculation():
    s = make_scenes().rename(columns={'field_code': 'field_id'})
    s = clean_scenes(s, 0.7)
    m = aggregate(s, ['NDRE', 'CIre'], 'monthly_mean')
    month = m[m.field_id == 'A'].sort_values('n_scenes').iloc[-1].period_start   # a busy month
    a = s[(s.field_id == 'A') & (s.date.dt.to_period('M').dt.start_time == month)]
    row = m[(m.field_id == 'A') & (m.period_start == month)].iloc[0]
    assert len(a) >= 2
    assert row.NDRE == pytest.approx(a.NDRE.mean())
    assert row.n_scenes == len(a)


def test_other_aggregations():
    s = clean_scenes(make_scenes().rename(columns={'field_code': 'field_id'}), 0.7)
    w = aggregate(s, ['NDRE'], 'weekly_mean')
    assert (w.period_start.dt.weekday == 0).all()
    sc = aggregate(s, ['NDRE'], 'scene')
    assert len(sc) == len(s)
    mx = aggregate(s, ['NDRE'], 'monthly_max')
    mn = aggregate(s, ['NDRE'], 'monthly_mean')
    assert (mx.NDRE >= mn.NDRE - 1e-12).all()
    assert len(all_periods('2024-01-01', '2025-01-01', 'monthly_mean')) == 12


def test_clean_drops_cloudy_and_duplicates():
    s = pd.DataFrame({'field_id': ['x', 'x', 'x'], 'date': ['2024-01-01', '2024-01-01', '2024-01-06'],
                      'NDRE': [0.3, 0.31, 0.2], 'clear_pixels': [300, 380, 100], 'field_pixels': [400, 400, 400]})
    c = clean_scenes(s, 0.7)
    assert len(c) == 1 and c.iloc[0].NDRE == 0.31


def test_unknown_index_rejected():
    with pytest.raises(ValueError):
        validate(['NDRE', 'XYZ'])


def test_full_run_finds_known_harvests(scenes_csv):
    store = FakeStore(make_run())
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'DONE', store.run.get('message')

    summ = {r['field_id']: r for r in store.tables['sat_field_summary']}
    harv = pd.DataFrame(store.tables['sat_harvests'])

    truth = {'id-A': ['2024-02-20', '2025-08-01'], 'id-B': ['2025-02-10'], 'id-E': ['2023-11-01', '2025-05-10']}
    for fid, dates in truth.items():
        found = sorted(harv[harv.field_id == fid].harvest_date)
        assert len(found) == len(dates), (fid, found)
        for f, t in zip(found, dates):
            assert abs((f - pd.Timestamp(t)).days) <= 21, (fid, f, t)

    assert summ['id-C']['cane_confidence'] == 'low'          # maize-like field
    assert summ['id-C']['stage'] == 'not cane-like'
    assert summ['id-A']['cycle_now'] == 'RATOON 2'           # one harvest after the record
    assert summ['id-B']['cycle_now'] == 'RATOON 1'
    assert summ['id-D']['stage'] == 'growing'
    for fid in ('id-A', 'id-B', 'id-D', 'id-E'):
        assert summ[fid]['cane_confidence'] == 'high'
        assert summ[fid]['date_check'] == 'match'

    vals = store.tables['sat_values']
    assert vals and set(vals[0]['values']) == {'NDRE', 'CIre'}
    assert store.run['rows_saved'] == len(vals)


def test_ndre_added_when_seasons_requested(scenes_csv):
    store = FakeStore(make_run(indices=['CIre']))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'DONE'
    assert set(store.tables['sat_values'][0]['values']) == {'CIre', 'NDRE'}


def test_without_seasons_only_values(scenes_csv):
    store = FakeStore(make_run(indices=['CIre'], detect_seasons=False, aggregation='monthly_median'))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'DONE'
    assert store.tables['sat_harvests'] == []
    assert set(store.tables['sat_values'][0]['values']) == {'CIre'}
    assert 'date_check' not in store.tables['sat_field_summary'][0]


def test_bad_run_marked_failed(scenes_csv):
    store = FakeStore(make_run(indices=['NOPE']))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'FAILED'
    assert 'Unknown index' in store.run['message']


def test_cancelled_run(scenes_csv):
    store = FakeStore(make_run(status='CANCELLED'))
    worker.process_run(store, store.run, scenes_csv=scenes_csv, today=TODAY)
    assert store.run['status'] == 'CANCELLED'
    assert store.tables['sat_values'] == []
