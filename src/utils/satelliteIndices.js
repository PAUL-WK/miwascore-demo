// Indices the satellite worker can compute (same list as pipeline/indices.py).
// `key` is the column name in the indices / indices_harmonized tables.
// `axis` puts indices with similar ranges on the same chart axis.
export const SAT_INDICES = [
  { key: 'ndre',    label: 'NDRE',    name: 'Normalised Difference Red Edge', formula: '(B8 - B5) / (B8 + B5)', axis: 'ratio' },
  { key: 'cire',    label: 'CIre',    name: 'Chlorophyll Index, red edge',    formula: 'B7 / B5 - 1',           axis: 'ci' },
  { key: 'cigreen', label: 'CIgreen', name: 'Chlorophyll Index, green',       formula: 'B8 / B3 - 1',           axis: 'ci' },
  { key: 'cvi',     label: 'CVI',     name: 'Chlorophyll Vegetation Index',   formula: 'B8 × B4 / B3²',         axis: 'ci' },
  { key: 'ndvi',    label: 'NDVI',    name: 'Normalised Difference Vegetation Index', formula: '(B8 - B4) / (B8 + B4)', axis: 'ratio' },
  { key: 'evi',     label: 'EVI',     name: 'Enhanced Vegetation Index',      formula: '2.5 (B8 - B4) / (B8 + 6 B4 - 7.5 B2 + 1)', axis: 'ratio' },
  { key: 'ndmi',    label: 'NDMI',    name: 'Normalised Difference Moisture Index', formula: '(B8 - B11) / (B8 + B11)', axis: 'ratio' },
]
export const SAT_INDEX_KEYS = SAT_INDICES.map(i => i.key)
export const indexInfo = k => SAT_INDICES.find(i => i.key === k) || { key: k, label: k.toUpperCase(), name: k, axis: 'ratio' }

export const PERIODS = [
  { value: 'month', label: 'Monthly' },
  { value: 'week',  label: 'Weekly' },
  { value: 'scene', label: 'Each scene' },
]
export const STATS = [
  { value: 'mean',   label: 'mean' },
  { value: 'median', label: 'median' },
  { value: 'max',    label: 'maximum' },
]
export function harmonizationLabel(period, stat) {
  if (period === 'scene') return 'Each scene'
  return `${PERIODS.find(p => p.value === period)?.label || period} ${STATS.find(s => s.value === stat)?.label || stat}`
}

export const RUN_STATUS_TONE = { QUEUED: 'blue', RUNNING: 'violet', DONE: 'green', FAILED: 'red', CANCELLED: 'slate' }
export const CONFIDENCE_TONE = { high: 'green', medium: 'amber', low: 'red' }
export const DATE_CHECK_TONE = { match: 'green', partial: 'amber', mismatch: 'red', 'no data': 'slate', 'no date': 'slate' }
export const STAGE_TONE = { growing: 'green', 'harvest due': 'amber', overdue: 'red', 'not cane-like': 'slate', unknown: 'slate' }
