// Read field boundaries from a file into plain GeoJSON features (EPSG:4326).
// Supports GeoJSON, KML, KMZ, zipped shapefile and CSV with a WKT geometry column.
import GeoJSON from 'ol/format/GeoJSON'
import KML from 'ol/format/KML'
import WKT from 'ol/format/WKT'
import { getArea } from 'ol/sphere'
import { unzipSync, strFromU8 } from 'fflate'

export const ACCEPTED_FIELD_FILES = '.geojson,.json,.kml,.kmz,.zip,.csv'
const OPTS = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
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
  const geomCol = cols.find(c => WKT_COLUMNS.includes(c.toLowerCase()))
  if (!geomCol) throw new Error(`no WKT geometry column found (looked for: ${WKT_COLUMNS.join(', ')})`)
  const wkt = new WKT()
  const feats = []
  rows.forEach((r, i) => {
    const raw = (r[geomCol] || '').trim().replace(/^SRID=\d+;/i, '')
    if (!raw) return
    try {
      const f = wkt.readFeature(raw, OPTS)
      const props = { ...r }
      delete props[geomCol]
      f.setProperties(props)
      feats.push(f)
    } catch {
      throw new Error(`row ${i + 2}: the geometry could not be read`)
    }
  })
  return toFeatures(feats)
}

export async function readFieldFile(file) {
  const ext = file.name.split('.').pop().toLowerCase()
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
  throw new Error('use a .geojson, .kml, .kmz, .zip (shapefile) or .csv file')
}

// Best guess for the ID / plant date / crop cycle columns
const GUESS = {
  id: ['field_id', 'field_code', 'lead_opportunity_id', 'lead_oppor', 'parcel_code', 'plot_no', 'id', 'name'],
  date: ['plant_dt', 'plant_date', 'planting_date', 'actual_date_of_plant_ratoon', 'actual_dat', 'ratoon_date'],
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
