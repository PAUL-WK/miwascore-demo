// Field sets, satellite index runs and their results, stored in Supabase.
import { supabase } from './supabase.js'

const PAGE = 1000

function check({ data, error }) {
  if (error) throw new Error(error.message)
  return data
}

// PostgREST returns at most 1000 rows per request, so read in pages
async function fetchAll(build) {
  const out = []
  for (let from = 0; ; from += PAGE) {
    const rows = check(await build().range(from, from + PAGE - 1))
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

export const satelliteService = {
  // -- auth ------------------------------------------------------------------
  async getSession() {
    return check(await supabase.auth.getSession()).session
  },
  async signIn(email, password) {
    return check(await supabase.auth.signInWithPassword({ email, password })).session
  },
  async signOut() {
    await supabase.auth.signOut()
  },
  onAuthChange(cb) {
    return supabase.auth.onAuthStateChange((_e, session) => cb(session)).data.subscription
  },

  // -- field sets --------------------------------------------------------------
  async listFieldSets() {
    return check(await supabase.from('field_sets').select('*').order('created_at', { ascending: false }))
  },
  async createFieldSet(meta, features, onProgress) {
    const set = check(await supabase.from('field_sets').insert(meta).select().single())
    try {
      for (let i = 0; i < features.length; i += 500) {
        const rows = features.slice(i, i + 500).map(f => ({ ...f, field_set_id: set.id }))
        check(await supabase.from('sat_fields').insert(rows))
        onProgress?.(Math.min(1, (i + rows.length) / features.length))
      }
    } catch (e) {
      await supabase.from('field_sets').delete().eq('id', set.id)   // don't leave a half-saved set
      throw e
    }
    return set
  },
  async deleteFieldSet(id) {
    check(await supabase.from('field_sets').delete().eq('id', id))
  },

  // -- runs ------------------------------------------------------------------
  async listRuns() {
    return check(await supabase.from('sat_runs')
      .select('*, field_sets(name, field_count)').order('created_at', { ascending: false }))
  },
  async getRun(id) {
    return check(await supabase.from('sat_runs').select('*, field_sets(name, field_count)').eq('id', id).single())
  },
  async createRun(run) {
    return check(await supabase.from('sat_runs').insert(run).select().single())
  },
  async runAgain(run) {
    const keep = ['field_set_id', 'name', 'indices', 'start_date', 'end_date', 'aggregation',
                  'cloud_threshold', 'min_clear_fraction', 'detect_seasons']
    return this.createRun(Object.fromEntries(keep.map(k => [k, run[k]])))
  },
  async cancelRun(id) {
    check(await supabase.from('sat_runs').update({ status: 'CANCELLED', message: 'Cancelled by user' })
      .eq('id', id).in('status', ['QUEUED', 'RUNNING']))
  },
  async deleteRun(id) {
    check(await supabase.from('sat_runs').delete().eq('id', id))
  },

  // -- results -----------------------------------------------------------------
  async getFieldSummaries(runId) {
    return fetchAll(() => supabase.from('sat_field_summary')
      .select('*, sat_fields(field_code, plant_date, crop_cycle, area_ha)')
      .eq('run_id', runId).order('field_id'))
  },
  async getFieldValues(runId, fieldId) {
    return fetchAll(() => supabase.from('sat_values')
      .select('period_start, n_scenes, clear_fraction, values')
      .eq('run_id', runId).eq('field_id', fieldId).order('period_start'))
  },
  async getFieldHarvests(runId, fieldId) {
    return check(await supabase.from('sat_harvests').select('*')
      .eq('run_id', runId).eq('field_id', fieldId).order('harvest_date'))
  },
  async getAllValues(runId) {
    return fetchAll(() => supabase.from('sat_values')
      .select('field_id, period_start, n_scenes, clear_fraction, values, sat_fields(field_code)')
      .eq('run_id', runId).order('field_id').order('period_start'))
  },
}

// One CSV row per field per period, one column per index
export function valuesToCsv(rows, indices) {
  const esc = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const head = ['field_code', 'period_start', 'n_scenes', 'clear_fraction', ...indices]
  const lines = rows.map(r => [r.sat_fields?.field_code, r.period_start, r.n_scenes, r.clear_fraction,
    ...indices.map(i => r.values?.[i])].map(esc).join(','))
  return [head.join(','), ...lines].join('\n')
}

export function downloadText(name, text, type = 'text/csv') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
