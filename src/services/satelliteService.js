// Layers, index runs and their results, stored in Supabase.
import { supabase } from './supabase.js'

const PAGE = 1000

function check({ data, error }) {
  if (error) throw new Error(error.message)
  return data
}

// The API returns at most 1000 rows per request, so read in pages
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

  // -- layers ------------------------------------------------------------------
  async listLayers() {
    return check(await supabase.from('layers').select('*').order('created_at', { ascending: false }))
  },
  // Creates the lyr_ table (all chosen columns), then loads the features in batches
  async createLayer(meta, columns, features, onProgress) {
    const layer = check(await supabase.rpc('create_layer', {
      p_name: meta.name,
      p_source_file: meta.sourceFile,
      p_geometry_type: meta.geometryType,
      p_columns: columns,
      p_field_id_column: meta.fieldIdColumn || null,
      p_plant_date_column: meta.plantDateColumn || null,
      p_crop_cycle_column: meta.cropCycleColumn || null,
      p_plot_no_column: meta.plotNoColumn || null,
    }))
    try {
      let done = 0
      for (let i = 0; i < features.length; i += 300) {
        const batch = features.slice(i, i + 300)
        done += check(await supabase.rpc('insert_layer_features', { p_layer_id: layer.id, p_features: batch })).length
        onProgress?.(Math.min(1, (i + batch.length) / features.length))
      }
      return { ...layer, feature_count: done }
    } catch (e) {
      await supabase.rpc('drop_layer', { p_layer_id: layer.id })   // don't leave a half-loaded table
      throw e
    }
  },
  // Append features to an existing layer table; returns the gids of the new rows
  async addFeatures(layerId, features, onProgress) {
    const gids = []
    for (let i = 0; i < features.length; i += 300) {
      const batch = features.slice(i, i + 300)
      gids.push(...check(await supabase.rpc('insert_layer_features', { p_layer_id: layerId, p_features: batch })))
      onProgress?.(Math.min(1, (i + batch.length) / features.length))
    }
    return gids
  },
  // gid, field_code, geometry (GeoJSON) of every row, e.g. to show the layer on a map
  async layerGeometries(layerId) {
    return fetchAll(() => supabase.rpc('layer_fields', { p_layer_id: layerId }))
  },
  async dropLayer(id) {
    check(await supabase.rpc('drop_layer', { p_layer_id: id }))
  },
  async layerRows(id, limit = 50, offset = 0) {
    return check(await supabase.rpc('layer_rows', { p_layer_id: id, p_limit: limit, p_offset: offset }))
  },

  // -- runs ------------------------------------------------------------------
  async listRuns() {
    return check(await supabase.from('index_runs')
      .select('*, layers(name, table_name, feature_count)').order('created_at', { ascending: false }))
  },
  async getRun(id) {
    return check(await supabase.from('index_runs').select('*, layers(name, table_name, feature_count)').eq('id', id).single())
  },
  async createRun(run) {
    return check(await supabase.from('index_runs').insert(run).select().single())
  },
  async runAgain(run) {
    const keep = ['layer_id', 'feature_gids', 'name', 'indices', 'start_date', 'end_date', 'period', 'stat',
                  'cloud_threshold', 'min_clear_fraction', 'detect_seasons']
    return this.createRun(Object.fromEntries(keep.map(k => [k, run[k]])))
  },
  async cancelRun(id) {
    check(await supabase.from('index_runs').update({ status: 'CANCELLED', message: 'Cancelled by user' })
      .eq('id', id).in('status', ['QUEUED', 'RUNNING']))
  },
  async deleteRun(id) {
    check(await supabase.from('index_runs').delete().eq('id', id))
  },

  // -- results -----------------------------------------------------------------
  async fieldStatus(runId) {
    return fetchAll(() => supabase.from('field_status').select('*').eq('run_id', runId).order('gid'))
  },
  async harmonized(runId, gid) {
    return fetchAll(() => supabase.from('indices_harmonized').select('*').eq('run_id', runId).eq('gid', gid).order('period_start'))
  },
  async harvests(runId, gid) {
    return check(await supabase.from('harvest_events').select('*').eq('run_id', runId).eq('gid', gid).order('harvest_date'))
  },
  async seasons(runId, gid) {
    return check(await supabase.from('crop_seasons').select('*').eq('run_id', runId).eq('gid', gid).order('season_no'))
  },
  async allHarmonized(runId) {
    return fetchAll(() => supabase.from('indices_harmonized').select('*').eq('run_id', runId).order('gid').order('period_start'))
  },
  async allRaw(runId) {
    return fetchAll(() => supabase.from('indices').select('*').eq('run_id', runId).order('gid').order('scene_date'))
  },
}

// CSV with PlotNo and field code added from field_status ({ gid: { plot_no, field_code } }), one column per index
export function rowsToCsv(rows, codes, dateKey, extra, indices) {
  const esc = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const head = ['gid', 'plot_no', 'field_code', dateKey, ...extra, ...indices]
  const lines = rows.map(r => [r.gid, codes[r.gid]?.plot_no, codes[r.gid]?.field_code, r[dateKey], ...extra.map(k => r[k]), ...indices.map(i => r[i])].map(esc).join(','))
  return [head.join(','), ...lines].join('\n')
}

export function downloadText(name, text, type = 'text/csv') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
