"""Per-field, per-scene index values from Sentinel-2 in Google Earth Engine."""
import json
import logging

import pandas as pd

from .indices import INDICES, bands_needed

log = logging.getLogger(__name__)

S2 = 'COPERNICUS/S2_SR_HARMONIZED'
CS_PLUS = 'GOOGLE_CLOUD_SCORE_PLUS/V1/S2_HARMONIZED'


def init_ee(service_account_json, project):
    """Authenticate with a service-account key (the JSON text, not a path)."""
    import ee
    info = json.loads(service_account_json)
    creds = ee.ServiceAccountCredentials(info['client_email'], key_data=service_account_json)
    ee.Initialize(creds, project=project or info.get('project_id'))
    return ee


def _scene_table(ee, fc, indices, start, end, cloud_threshold, max_scene_cloud):
    bands = bands_needed(indices)

    def add_indices(img):
        clear = img.select('cs_cdf').gte(cloud_threshold)
        r = img.select(bands).divide(10000)
        band_map = {b: r.select(b) for b in bands}
        out = [r.expression(INDICES[n]['expr'], band_map).rename(n) for n in indices]
        stack = ee.Image.cat(out).updateMask(clear)
        # PX counts every pixel in the field, cloud or not, to get the clear share
        return (stack.addBands(ee.Image(1).rename('PX'))
                .set('system:time_start', img.get('system:time_start'))
                .set('satellite', img.get('SPACECRAFT_NAME')))

    col = (ee.ImageCollection(S2)
           .filterBounds(fc.geometry())
           .filterDate(start, end)
           .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', max_scene_cloud))
           .linkCollection(ee.ImageCollection(CS_PLUS), ['cs_cdf'])
           .map(add_indices))

    reducer = ee.Reducer.mean().combine(reducer2=ee.Reducer.count(), sharedInputs=True)
    first = indices[0]

    def per_image(img):
        date = img.date().format('YYYY-MM-dd')
        sat = img.get('satellite')
        stats = img.reduceRegions(collection=fc, reducer=reducer, scale=10, tileScale=4)
        stats = stats.filter(ee.Filter.notNull([f'{first}_mean']))

        def to_row(f):
            props = {'gid': f.get('gid'), 'date': date, 'satellite': sat,
                     'clear_pixels': f.get(f'{first}_count'), 'field_pixels': f.get('PX_count')}
            for n in indices:
                props[n] = f.get(f'{n}_mean')
            return ee.Feature(None, props)

        return stats.map(to_row)

    return col.map(per_image).flatten()


def extract_scenes(ee, fields, indices, start, end, cloud_threshold=0.6, max_scene_cloud=85,
                   chunk_size=40, on_progress=None, should_stop=None):
    """Return a DataFrame: gid, date, satellite, <indices...>, clear_pixels, field_pixels.

    fields: list of dicts with 'gid' and 'geometry' (GeoJSON).
    The work is split into chunks of fields and calendar years so each Earth
    Engine request stays well inside its limits.
    """
    years = list(range(pd.Timestamp(start).year, pd.Timestamp(end).year + 1))
    chunks = [fields[i:i + chunk_size] for i in range(0, len(fields), chunk_size)]
    total = len(chunks) * len(years)
    frames, done = [], 0

    for chunk in chunks:
        fc = ee.FeatureCollection([ee.Feature(ee.Geometry(f['geometry']), {'gid': int(f['gid'])}) for f in chunk])
        for y in years:
            if should_stop and should_stop():
                raise InterruptedError('Run was cancelled')
            s = max(pd.Timestamp(start), pd.Timestamp(f'{y}-01-01')).strftime('%Y-%m-%d')
            e = min(pd.Timestamp(end), pd.Timestamp(f'{y + 1}-01-01')).strftime('%Y-%m-%d')
            if s >= e:
                done += 1
                continue
            table = _scene_table(ee, fc, indices, s, e, cloud_threshold, max_scene_cloud)
            df = ee.data.computeFeatures({'expression': table, 'fileFormat': 'PANDAS_DATAFRAME'})
            if len(df):
                frames.append(df.drop(columns=[c for c in ('geo',) if c in df.columns]))
            done += 1
            if on_progress:
                on_progress(done / total)
            log.info('chunk %d/%d: %d rows', done, total, len(df))

    cols = ['gid', 'date', 'satellite', *indices, 'clear_pixels', 'field_pixels']
    if not frames:
        return pd.DataFrame(columns=cols)
    out = pd.concat(frames, ignore_index=True)
    out['date'] = pd.to_datetime(out['date'])
    return out[cols]
