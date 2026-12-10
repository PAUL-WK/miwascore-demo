"""Small Supabase (PostgREST) client for the worker. Uses the service-role key."""
import json
import math
from datetime import date, datetime, timezone

import requests


def _clean(v):
    """Make values JSON-safe: NaN/NaT -> null, dates -> 'YYYY-MM-DD', numpy -> Python."""
    if v is None:
        return None
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    try:
        import pandas as pd
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(v, datetime):           # includes pandas Timestamp
        if (v.hour, v.minute, v.second, v.microsecond) == (0, 0, 0, 0):
            return v.strftime('%Y-%m-%d')
        return v.isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if hasattr(v, 'item'):                 # numpy scalar
        return _clean(v.item())
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    return v


RESULT_TABLES = ('indices', 'indices_harmonized', 'harvest_events', 'crop_seasons', 'field_status')


class Store:
    def __init__(self, url, service_key, timeout=60):
        self.base = url.rstrip('/') + '/rest/v1'
        self.s = requests.Session()
        self.s.headers.update({
            'apikey': service_key,
            'Authorization': f'Bearer {service_key}',
            'Content-Type': 'application/json',
        })
        self.timeout = timeout

    def _req(self, method, path, **kw):
        r = self.s.request(method, f'{self.base}/{path}', timeout=self.timeout, **kw)
        if r.status_code >= 400:
            raise RuntimeError(f'Supabase {method} {path.split("?")[0]} failed ({r.status_code}): {r.text[:300]}')
        return r.json() if r.text else None

    # -- runs ---------------------------------------------------------------
    def claim_next_run(self):
        """Take the oldest QUEUED run and mark it RUNNING. Returns the run or None."""
        rows = self._req('GET', 'index_runs?status=eq.QUEUED&order=created_at.asc&limit=1&select=*')
        if not rows:
            return None
        run = rows[0]
        now = datetime.now(timezone.utc).isoformat()
        claimed = self._req(
            'PATCH', f'index_runs?id=eq.{run["id"]}&status=eq.QUEUED',
            data=json.dumps({'status': 'RUNNING', 'started_at': now, 'progress': 0, 'message': 'Started'}),
            headers={'Prefer': 'return=representation'})
        return claimed[0] if claimed else None   # another worker got it first

    def get_run(self, run_id):
        rows = self._req('GET', f'index_runs?id=eq.{run_id}&select=*')
        return rows[0] if rows else None

    def update_run(self, run_id, **fields):
        self._req('PATCH', f'index_runs?id=eq.{run_id}', data=json.dumps(_clean(fields)),
                  headers={'Prefer': 'return=minimal'})

    def is_cancelled(self, run_id):
        run = self.get_run(run_id)
        return run is None or run['status'] == 'CANCELLED'

    # -- fields ---------------------------------------------------------------
    def get_fields(self, layer_id, page=1000):
        """gid, field_code, plant_date, crop_cycle, area_ha, geometry for every row of the layer table."""
        out, offset = [], 0
        while True:
            rows = self._req('POST', f'rpc/layer_fields?limit={page}&offset={offset}',
                             data=json.dumps({'p_layer_id': layer_id}))
            out.extend(rows)
            if len(rows) < page:
                return out
            offset += page

    # -- results --------------------------------------------------------------
    def clear_results(self, run_id):
        for t in RESULT_TABLES:
            self._req('DELETE', f'{t}?run_id=eq.{run_id}', headers={'Prefer': 'return=minimal'})

    def insert(self, table, rows, batch=1000):
        for i in range(0, len(rows), batch):
            self._req('POST', table, data=json.dumps(_clean(rows[i:i + batch])),
                      headers={'Prefer': 'return=minimal'})
        return len(rows)
