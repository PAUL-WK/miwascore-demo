// One place for the portal's table/record standard (header card, buttons, pills)
export const BTN_PRIMARY = 'inline-flex items-center gap-2 rounded-md bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-50'
export const BTN_OUTLINE = 'inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50'
export const BTN_DANGER  = 'inline-flex items-center gap-2 rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50'

export const TONE = {
  green:  'bg-green-50 text-green-700 border-green-300',
  amber:  'bg-amber-50 text-amber-700 border-amber-300',
  blue:   'bg-blue-50 text-blue-700 border-blue-300',
  violet: 'bg-violet-50 text-violet-700 border-violet-300',
  red:    'bg-red-50 text-red-700 border-red-300',
  slate:  'bg-slate-50 text-slate-600 border-slate-300',
}
export const STATUS_TONE = {
  ACTIVE: 'green', APPROVED: 'amber', SUBMITTED: 'blue', UNDER_REVIEW: 'violet',
  REJECTED: 'red', DEFAULTED: 'red', REPAID: 'slate', CLOSED: 'slate', DRAFT: 'slate',
  DISBURSED: 'green', PENDING: 'slate', CHS_CHECK_PASSED: 'amber', CHS_CHECK_FAILED: 'red', SKIPPED: 'slate',
  OPEN: 'red', RESOLVED: 'green', MATCHED: 'green', PARTIAL: 'amber', NO_DELIVERY: 'red',
  LOW: 'green', MEDIUM: 'amber', HIGH: 'red',
}
