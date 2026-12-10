// Indices the satellite worker can compute (same list as pipeline/indices.py).
// `axis` puts indices with similar ranges on the same chart axis.
export const SAT_INDICES = [
  { key: 'NDRE',    label: 'NDRE',    name: 'Normalised Difference Red Edge', formula: '(B8 - B5) / (B8 + B5)', axis: 'ratio' },
  { key: 'CIre',    label: 'CIre',    name: 'Chlorophyll Index, red edge',    formula: 'B7 / B5 - 1',           axis: 'ci' },
  { key: 'CIgreen', label: 'CIgreen', name: 'Chlorophyll Index, green',       formula: 'B8 / B3 - 1',           axis: 'ci' },
  { key: 'CVI',     label: 'CVI',     name: 'Chlorophyll Vegetation Index',   formula: 'B8 × B4 / B3²',         axis: 'ci' },
  { key: 'NDVI',    label: 'NDVI',    name: 'Normalised Difference Vegetation Index', formula: '(B8 - B4) / (B8 + B4)', axis: 'ratio' },
  { key: 'EVI',     label: 'EVI',     name: 'Enhanced Vegetation Index',      formula: '2.5 (B8 - B4) / (B8 + 6 B4 - 7.5 B2 + 1)', axis: 'ratio' },
  { key: 'NDMI',    label: 'NDMI',    name: 'Normalised Difference Moisture Index', formula: '(B8 - B11) / (B8 + B11)', axis: 'ratio' },
]
export const indexInfo = k => SAT_INDICES.find(i => i.key === k) || { key: k, label: k, name: k, axis: 'ratio' }

export const AGGREGATIONS = [
  { value: 'monthly_mean',   label: 'Monthly mean' },
  { value: 'monthly_median', label: 'Monthly median' },
  { value: 'monthly_max',    label: 'Monthly maximum' },
  { value: 'weekly_mean',    label: 'Weekly mean' },
  { value: 'scene',          label: 'Each scene (no aggregation)' },
]
export const aggregationLabel = v => AGGREGATIONS.find(a => a.value === v)?.label || v

export const RUN_STATUS_TONE = { QUEUED: 'blue', RUNNING: 'violet', DONE: 'green', FAILED: 'red', CANCELLED: 'slate' }
export const CONFIDENCE_TONE = { high: 'green', medium: 'amber', low: 'red' }
export const DATE_CHECK_TONE = { match: 'green', partial: 'amber', mismatch: 'red', 'no data': 'slate', 'no date': 'slate' }
export const STAGE_TONE = { growing: 'green', 'harvest due': 'amber', overdue: 'red', 'not cane-like': 'slate', unknown: 'slate' }
