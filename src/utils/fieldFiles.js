// Read field boundaries from a file into plain GeoJSON features (EPSG:4326).
// Supports GeoPackage, GeoJSON, KML, KMZ, zipped shapefile and CSV with a WKT or hex WKB geometry column.
import GeoJSON from 'ol/format/GeoJSON'
import KML from 'ol/format/KML'
import WKT from 'ol/format/WKT'
import WKB from 'ol/format/WKB'
import { getArea } from 'ol/sphere'
import { unzipSync, strFromU8 } from 'fflate'

export const ACCEPTED_FIELD_FILES = '.gpkg,.geojson,.json,.kml,.kmz,.zip,.csv'
const OPTS = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
// Geometry columns, in order of preference. Values may be WKT text or PostGIS hex (E)WKB, as pgAdmin exports `geom`.
const WKT_COLUMNS = ['wkt', 'geom', 'geometry', 'the_geom', 'shape', 'boundary']

// Minimal CSV parser: quoted values may contain commas, quotes ("") and new lines
export function parseCsv(text) {
  const rows = []
  let row = [], cur = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++ }
      else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cur); cur = ''
      if (row.some(v => v !== '')) rows.push(row)
      row = []
    } else cur += c
  }
  row.push(cur)
  if (row.some(v => v !== '')) rows.push(row)
  if (!rows.length) return []
  const head = rows[0].map(h => h.trim())
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

function toFeatures(olFeatures) {
  const fmt = new GeoJSON()
  const out = []
  for (const f of olFeatures) {
    const g = f.getGeometry()
    if (!g) continue
    const t = g.getType()
    if (t !== 'Polygon' && t !== 'MultiPolygon') continue
    const props = { ...f.getProperties() }
    delete props[f.getGeometryName()]
    out.push({
      properties: props,
      geometry: fmt.writeGeometryObject(g, { ...OPTS, decimals: 7 }),
      area_ha: Math.round(getArea(g) / 100) / 100,   // m² -> ha, 2 decimals
    })
  }
  return out
}

// GeoPackage: read in the browser with SQLite compiled to WebAssembly (loaded only when needed)
let sqlPromise = null
async function loadSql() {
  if (!sqlPromise) {
    sqlPromise = Promise.all([import('sql.js'), import('sql.js/dist/sql-wasm.wasm?url')])
      .then(([m, wasm]) => m.default({ locateFile: () => wasm.default }))
  }
  return sqlPromise
}
async function readGpkg(file, table) {
  const [{ readGeoPackage }, SQL] = await Promise.all([import('./geopackage.js'), loadSql()])
  const { layers, layer, collection } = readGeoPackage(SQL, new Uint8Array(await file.arrayBuffer()), table)
  const feats = toFeatures(new GeoJSON().readFeatures(collection, OPTS))
  feats.layers = layers          // the file's feature layers, so the user can pick another one
  feats.layer = layer.table
  return feats
}

async function readShapefileZip(file) {
  const { parseZip } = await import('shpjs')
  const parsed = await parseZip(await file.arrayBuffer())
  const collections = Array.isArray(parsed) ? parsed : [parsed]
  const feats = collections.flatMap(fc => new GeoJSON().readFeatures(fc, OPTS))
  return toFeatures(feats)
}

function readCsv(text) {
  const rows = parseCsv(text)
  if (!rows.length) throw new Error('the CSV has no rows')
  const cols = Object.keys(rows[0])
  const geomCols = cols.filter(c => WKT_COLUMNS.includes(c.toLowerCase()))
    .sort((a, b) => WKT_COLUMNS.indexOf(a.toLowerCase()) - WKT_COLUMNS.indexOf(b.toLowerCase()))
  if (!geomCols.length) throw new Error(`no geometry column found (looked for: ${WKT_COLUMNS.join(', ')})`)
  const geomCol = geomCols[0]
  const wkt = new WKT(), wkb = new WKB()
  const feats = []
  rows.forEach((r, i) => {
    const raw = (r[geomCol] || '').trim().replace(/^SRID=\d+;/i, '')
    if (!raw) return
    try {
      const f = /^[0-9a-f]+$/i.test(raw) ? wkb.readFeature(raw, OPTS) : wkt.readFeature(raw, OPTS)
      const props = { ...r }
      geomCols.forEach(c => delete props[c])   // don't store the geometry again as text
      f.setProperties(props)
      feats.push(f)
    } catch {
      throw new Error(`row ${i + 2}: the geometry could not be read`)
    }
  })
  return toFeatures(feats)
}

// `options.layer`: for a GeoPackage with several feature layers, the table to read (default: the first)
export async function readFieldFile(file, options = {}) {
  const ext = file.name.split('.').pop().toLowerCase()
  if (ext === 'gpkg') return readGpkg(file, options.layer)
  if (ext === 'geojson' || ext === 'json') return toFeatures(new GeoJSON().readFeatures(await file.text(), OPTS))
  if (ext === 'kml') return toFeatures(new KML({ extractStyles: false }).readFeatures(await file.text(), OPTS))
  if (ext === 'kmz') {
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()))
    const name = Object.keys(files).find(n => n.toLowerCase().endsWith('.kml'))
    if (!name) throw new Error('no KML inside this KMZ')
    return toFeatures(new KML({ extractStyles: false }).readFeatures(strFromU8(files[name]), OPTS))
  }
  if (ext === 'zip') return readShapefileZip(file)
  if (ext === 'csv') return readCsv(await file.text())
  throw new Error('use a .gpkg, .geojson, .kml, .kmz, .zip (shapefile) or .csv file')
}

// Best guess for the ID / plant date / crop cycle columns
const GUESS = {
  id: ['field_id', 'field_code', 'lead_opportunity_id', 'lead_oppor', 'parcel_code', 'plot_no', 'id', 'name'],
  date: ['plant_dt', 'plant_date', 'plant_ratoon_date', 'planting_date', 'actual_date_of_plant_ratoon', 'actual_dat', 'plant_rato', 'ratoon_date'],
  cycle: ['cycle', 'crop_cycle', 'current_crop_cycle', 'current_cr'],
}
export function guessColumn(columns, kind) {
  const lower = columns.map(c => c.toLowerCase())
  for (const g of GUESS[kind]) {
    const i = lower.indexOf(g)
    if (i >= 0) return columns[i]
  }
  return ''
}

// Accepts 2024-03-01, 2024-03-01T00:00:00, 01/03/2024 (day first) or a Date
export function toIsoDate(v) {
  if (v == null || v === '') return null
  // shapefile readers build dates at local midnight: read them back in local time, not UTC,
  // otherwise east of Greenwich (e.g. Nairobi, UTC+3) every date moves a day earlier
  if (v instanceof Date) {
    if (isNaN(v)) return null
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/)   // shapefile dates
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  const d = new Date(s)
  return isNaN(d) ? null : d.toISOString().slice(0, 10)
}

// ── Turning file columns into table columns ─────────────────────────────────
const RESERVED = ['gid', 'geom', 'area_ha', 'created_at']

// Postgres-safe column name: lower case, letters/digits/underscore, max 63 characters
export function safeColumnName(name, taken = new Set()) {
  let c = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  if (!c) c = 'column'
  if (/^[0-9]/.test(c)) c = `c_${c}`
  if (RESERVED.includes(c)) c = `${c}_src`
  c = c.slice(0, 55)
  let out = c, n = 2
  while (taken.has(out)) out = `${c}_${n++}`
  taken.add(out)
  return out
}

const isNum = v => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v.trim()))
const isBool = v => typeof v === 'boolean' || (typeof v === 'string' && /^(true|false)$/i.test(v.trim()))
const isDate = v => v instanceof Date || (typeof v === 'string' && /^(\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})/.test(v.trim()) && toIsoDate(v) !== null)

// Guess a column type from its values (text unless every non-empty value fits)
export function guessType(values) {
  const vals = values.filter(v => v !== null && v !== undefined && v !== '')
  if (!vals.length) return 'text'
  if (vals.every(isBool)) return 'boolean'
  if (vals.every(isNum)) return 'numeric'
  if (vals.every(isDate)) return 'date'
  return 'text'
}

// One entry per source column: { name, column, type, include }
export function buildColumns(features) {
  const names = []
  const seen = new Set()
  features.forEach(f => Object.keys(f.properties || {}).forEach(k => { if (!seen.has(k)) { seen.add(k); names.push(k) } }))
  const taken = new Set()
  return names.map(name => ({
    name,
    column: safeColumnName(name, taken),
    type: guessType(features.slice(0, 2000).map(f => f.properties?.[name])),
    include: true,
  }))
}

// Value in the right form for the column type (null when it can't be converted)
export function toColumnValue(v, type) {
  if (v === null || v === undefined || v === '') return null
  if (type === 'numeric') { const n = Number(String(v).trim()); return isFinite(n) ? n : null }
  if (type === 'boolean') return typeof v === 'boolean' ? v : /^true$/i.test(String(v).trim()) ? true : /^false$/i.test(String(v).trim()) ? false : null
  if (type === 'date') return toIsoDate(v)
  return v instanceof Date ? toIsoDate(v) : String(v)
}
