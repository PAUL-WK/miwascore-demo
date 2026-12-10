// Parcels (by PlotNo), farmers and loans, stored in Supabase next to the satellite tables.
import { supabase } from './supabase.js'

const PAGE = 1000
function check({ data, error }) {
  if (error) throw new Error(error.message)
  return data
}
async function fetchAll(build) {
  const out = []
  for (let from = 0; ; from += PAGE) {
    const rows = check(await build().range(from, from + PAGE - 1))
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

export const LOAN_STATUSES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'DISBURSED', 'REPAID', 'DEFAULTED', 'CLOSED']
// Which status a loan can move to next
export const LOAN_NEXT = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'REJECTED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: ['DISBURSED', 'REJECTED'],
  DISBURSED: ['REPAID', 'DEFAULTED'],
  DEFAULTED: ['REPAID', 'CLOSED'],
  REPAID: ['CLOSED'],
  REJECTED: [],
  CLOSED: [],
}

export const registerService = {
  // -- parcels ---------------------------------------------------------------
  async parcels() {
    return fetchAll(() => supabase.from('parcel_overview').select('*').order('plot_no'))
  },
  async parcelsOf(plotNos) {
    if (!plotNos?.length) return []
    return check(await supabase.from('parcel_overview').select('*').in('plot_no', plotNos).order('plot_no'))
  },

  // -- farmers ---------------------------------------------------------------
  async farmers() {
    return fetchAll(() => supabase.from('farmer_overview').select('*').order('farmer_no'))
  },
  async farmer(id) {
    return check(await supabase.from('farmer_overview').select('*').eq('id', id).single())
  },
  // rows: [{ plot_no, full_name, id_number, phone, role, share_pct, attributes }]; returns the import report
  async importFarmers(rows, onProgress) {
    const total = { rows: 0, farmers_created: 0, farmers_updated: 0, farmers_without_id: 0, parcels_linked: 0,
      rows_without_plot: 0, unknown_plots: [], skipped: [] }
    for (let i = 0; i < rows.length; i += 5000) {
      const r = check(await supabase.rpc('import_farmers', { p_rows: rows.slice(i, i + 5000) }))
      for (const k of ['rows', 'farmers_created', 'farmers_updated', 'farmers_without_id', 'parcels_linked', 'rows_without_plot']) total[k] += r[k] || 0
      // row numbers in the report are per batch
      total.unknown_plots.push(...(r.unknown_plots || []).map(x => ({ ...x, row: x.row + i })))
      total.skipped.push(...(r.skipped || []).map(x => ({ ...x, row: x.row + i })))
      onProgress?.(Math.min(1, (i + 5000) / rows.length))
    }
    return total
  },
  async updateFarmer(id, values) {
    return check(await supabase.from('farmers').update({ ...values, updated_at: new Date().toISOString() }).eq('id', id).select().single())
  },
  async deleteFarmer(id) {
    check(await supabase.from('farmers').delete().eq('id', id))
  },
  async linkParcel(farmerId, plotNo, role = 'owner', sharePct = null) {
    check(await supabase.from('farmer_parcels').upsert({ farmer_id: farmerId, plot_no: plotNo, role, share_pct: sharePct }))
  },
  async unlinkParcel(farmerId, plotNo) {
    check(await supabase.from('farmer_parcels').delete().eq('farmer_id', farmerId).eq('plot_no', plotNo))
  },

  // -- loans -----------------------------------------------------------------
  async loans(farmerId = null) {
    return fetchAll(() => {
      let q = supabase.from('loan_overview').select('*').order('loan_no', { ascending: false })
      if (farmerId) q = q.eq('farmer_id', farmerId)
      return q
    })
  },
  async loan(id) {
    return check(await supabase.from('loan_overview').select('*').eq('id', id).single())
  },
  // Creates the loan, then secures it on the chosen parcels (they must be the farmer's)
  async createLoan(loan, plotNos) {
    const row = check(await supabase.from('loans').insert(loan).select().single())
    if (plotNos.length) {
      const res = await supabase.from('loan_parcels').insert(plotNos.map(p => ({ loan_id: row.id, plot_no: p })))
      if (res.error) {
        await supabase.from('loans').delete().eq('id', row.id)
        throw new Error(res.error.message)
      }
    }
    return row
  },
  async setLoanStatus(id, status, extra = {}) {
    check(await supabase.from('loans').update({ status, ...extra, updated_at: new Date().toISOString() }).eq('id', id))
  },
  async deleteLoan(id) {
    check(await supabase.from('loans').delete().eq('id', id))
  },
}
