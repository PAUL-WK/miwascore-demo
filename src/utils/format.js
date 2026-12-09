// Shared display formats — banking style (Kenya): KES amounts, day-month-year dates
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function fmtDate(v) {
  if (!v) return '—'
  const d = new Date(v)
  if (isNaN(d)) return '—'
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}
export function fmtDateTime(v) {
  if (!v) return '—'
  const d = new Date(v)
  if (isNaN(d)) return '—'
  return `${fmtDate(d)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
export function fmtMonth(v) {
  const m = typeof v === 'string' && v.match(/^(\d{4})-(\d{2})/)
  if (m) return `${MONTHS[Number(m[2]) - 1]} ${m[1].slice(2)}`   // calendar month as written, no timezone shift
  const d = new Date(v)
  return isNaN(d) ? '—' : `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`
}
export function kes(n) {
  if (n == null || isNaN(n)) return '—'
  return `KES ${Math.round(Number(n)).toLocaleString('en-KE')}`
}
export function kesShort(n) {
  if (n == null || isNaN(n)) return '—'
  const v = Number(n)
  if (Math.abs(v) >= 1e9) return `KES ${(v / 1e9).toFixed(2)}B`
  if (Math.abs(v) >= 1e6) return `KES ${(v / 1e6).toFixed(2)}M`
  if (Math.abs(v) >= 1e3) return `KES ${Math.round(v / 1e3).toLocaleString('en-KE')}K`
  return `KES ${Math.round(v)}`
}
export const pct = (n, d = 1) => (n == null || isNaN(n) ? '—' : `${Number(n).toFixed(d)}%`)
export const bandOf = s => (s == null ? null : s >= 70 ? 'LOW' : s >= 40 ? 'MEDIUM' : 'HIGH')
export const BAND_STYLE = {
  LOW:    { label: 'Low risk',    pill: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200', text: 'text-emerald-700', hex: '#059669' },
  MEDIUM: { label: 'Medium risk', pill: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',       text: 'text-amber-700',   hex: '#d97706' },
  HIGH:   { label: 'High risk',   pill: 'bg-red-50 text-red-700 ring-1 ring-red-200',             text: 'text-red-700',     hex: '#dc2626' },
}
export const STATUS_STYLE = {
  DRAFT:        'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
  SUBMITTED:    'bg-blue-50 text-blue-700 ring-1 ring-blue-200',
  UNDER_REVIEW: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200',
  APPROVED:     'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
  REJECTED:     'bg-red-50 text-red-700 ring-1 ring-red-200',
  DISBURSED:    'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  ACTIVE:       'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  DEFAULTED:    'bg-red-100 text-red-800 ring-1 ring-red-300',
  REPAID:       'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
  CLOSED:       'bg-slate-100 text-slate-500 ring-1 ring-slate-200',
}
export const statusLabel = s => (s || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase())
