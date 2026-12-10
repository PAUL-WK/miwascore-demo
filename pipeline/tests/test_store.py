import json

import pandas as pd

from pipeline.store import Store


class FakeResponse:
    def __init__(self, status=200, body=None):
        self.status_code = status
        self.text = '' if body is None else json.dumps(body)

    def json(self):
        return json.loads(self.text)


def make_store(responses):
    s = Store('https://x.supabase.co/', 'service-key')
    calls = []

    def request(method, url, **kw):
        calls.append({'method': method, 'url': url, **kw})
        return responses.pop(0) if responses else FakeResponse(201)

    s.s.request = request
    return s, calls


def test_headers_and_base_url():
    s, _ = make_store([])
    assert s.base == 'https://x.supabase.co/rest/v1'
    assert s.s.headers['apikey'] == 'service-key'
    assert s.s.headers['Authorization'] == 'Bearer service-key'


def test_claim_only_if_still_queued():
    run = {'id': 'r1', 'status': 'QUEUED'}
    s, calls = make_store([FakeResponse(200, [run]), FakeResponse(200, [{**run, 'status': 'RUNNING'}])])
    got = s.claim_next_run()
    assert got['status'] == 'RUNNING'
    assert '/index_runs?' in calls[1]['url'] and 'status=eq.QUEUED' in calls[1]['url'] and calls[1]['method'] == 'PATCH'
    assert json.loads(calls[1]['data'])['status'] == 'RUNNING'


def test_claim_lost_to_other_worker():
    s, _ = make_store([FakeResponse(200, [{'id': 'r1'}]), FakeResponse(200, [])])
    assert s.claim_next_run() is None


def test_insert_batches_and_serialises():
    s, calls = make_store([])
    rows = [{'period_start': pd.Timestamp('2024-01-01'), 'ndre': float('nan'), 'cire': 2.5}] * 2500
    assert s.insert('indices_harmonized', rows, batch=1000) == 2500
    assert [len(json.loads(c['data'])) for c in calls] == [1000, 1000, 500]
    first = json.loads(calls[0]['data'])[0]
    assert first == {'period_start': '2024-01-01', 'ndre': None, 'cire': 2.5}


def test_get_fields_pages():
    page1 = [{'gid': i} for i in range(1000)]
    s, calls = make_store([FakeResponse(200, page1), FakeResponse(200, [{'gid': 1001}])])
    assert len(s.get_fields('layer-1')) == 1001
    assert calls[0]['method'] == 'POST' and '/rpc/layer_fields?' in calls[0]['url']
    assert json.loads(calls[0]['data']) == {'p_layer_id': 'layer-1'}
    assert 'offset=1000' in calls[1]['url']


def test_errors_raise():
    s, _ = make_store([FakeResponse(401, {'message': 'bad key'})])
    try:
        s.get_run('r')
    except RuntimeError as e:
        assert '401' in str(e)
    else:
        raise AssertionError('expected an error')
