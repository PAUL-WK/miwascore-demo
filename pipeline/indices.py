"""Vegetation indices available to runs.

Keys are the column names in the `indices` and `indices_harmonized` tables.
Each index is band maths on Sentinel-2 surface reflectance (0-1); band names
follow COPERNICUS/S2_SR_HARMONIZED: B2 blue, B3 green, B4 red, B5/B7 red edge,
B8 NIR, B11 SWIR.

To add an index: add it here and in src/utils/satelliteIndices.js, then run
`select public.add_index_column('<name>');` once in Supabase.
"""

INDICES = {
    'ndre':    {'expr': '(B8 - B5) / (B8 + B5)',                         'bands': ['B5', 'B8'],
                'label': 'NDRE', 'name': 'Normalised Difference Red Edge'},
    'cire':    {'expr': 'B7 / B5 - 1',                                   'bands': ['B5', 'B7'],
                'label': 'CIre', 'name': 'Chlorophyll Index, red edge'},
    'cigreen': {'expr': 'B8 / B3 - 1',                                   'bands': ['B3', 'B8'],
                'label': 'CIgreen', 'name': 'Chlorophyll Index, green'},
    'cvi':     {'expr': 'B8 * B4 / (B3 * B3)',                           'bands': ['B3', 'B4', 'B8'],
                'label': 'CVI', 'name': 'Chlorophyll Vegetation Index'},
    'ndvi':    {'expr': '(B8 - B4) / (B8 + B4)',                         'bands': ['B4', 'B8'],
                'label': 'NDVI', 'name': 'Normalised Difference Vegetation Index'},
    'evi':     {'expr': '2.5 * (B8 - B4) / (B8 + 6 * B4 - 7.5 * B2 + 1)', 'bands': ['B2', 'B4', 'B8'],
                'label': 'EVI', 'name': 'Enhanced Vegetation Index'},
    'ndmi':    {'expr': '(B8 - B11) / (B8 + B11)',                       'bands': ['B8', 'B11'],
                'label': 'NDMI', 'name': 'Normalised Difference Moisture Index'},
}


def validate(names):
    """Return the index column names (lower case, no repeats), or raise if one is unknown."""
    names = [str(n).lower() for n in names]
    bad = [n for n in names if n not in INDICES]
    if bad:
        raise ValueError(f"Unknown index: {', '.join(bad)}. Available: {', '.join(INDICES)}")
    return list(dict.fromkeys(names))


def bands_needed(names):
    out = []
    for n in names:
        for b in INDICES[n]['bands']:
            if b not in out:
                out.append(b)
    return out
