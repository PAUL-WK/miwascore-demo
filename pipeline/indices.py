"""Vegetation indices available to runs.

Each index is a band-math expression on Sentinel-2 surface reflectance (0-1).
Band names follow COPERNICUS/S2_SR_HARMONIZED: B2 blue, B3 green, B4 red,
B5/B7 red edge, B8 NIR, B11 SWIR.
"""

INDICES = {
    'NDRE':    {'expr': '(B8 - B5) / (B8 + B5)',             'bands': ['B5', 'B8'],
                'label': 'Normalised Difference Red Edge'},
    'CIre':    {'expr': 'B7 / B5 - 1',                       'bands': ['B5', 'B7'],
                'label': 'Chlorophyll Index, red edge'},
    'CIgreen': {'expr': 'B8 / B3 - 1',                       'bands': ['B3', 'B8'],
                'label': 'Chlorophyll Index, green'},
    'CVI':     {'expr': 'B8 * B4 / (B3 * B3)',               'bands': ['B3', 'B4', 'B8'],
                'label': 'Chlorophyll Vegetation Index'},
    'NDVI':    {'expr': '(B8 - B4) / (B8 + B4)',             'bands': ['B4', 'B8'],
                'label': 'Normalised Difference Vegetation Index'},
    'EVI':     {'expr': '2.5 * (B8 - B4) / (B8 + 6 * B4 - 7.5 * B2 + 1)', 'bands': ['B2', 'B4', 'B8'],
                'label': 'Enhanced Vegetation Index'},
    'NDMI':    {'expr': '(B8 - B11) / (B8 + B11)',           'bands': ['B8', 'B11'],
                'label': 'Normalised Difference Moisture Index'},
}


def validate(names):
    """Return the list of index names, or raise if one is unknown."""
    bad = [n for n in names if n not in INDICES]
    if bad:
        raise ValueError(f"Unknown index: {', '.join(bad)}. Available: {', '.join(INDICES)}")
    return list(dict.fromkeys(names))  # keep order, drop repeats


def bands_needed(names):
    out = []
    for n in names:
        for b in INDICES[n]['bands']:
            if b not in out:
                out.append(b)
    return out
