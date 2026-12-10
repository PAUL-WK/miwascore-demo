// Read polygon features from a GeoPackage (.gpkg) into GeoJSON in EPSG:4326.
// A GeoPackage is an SQLite file; `SQL` is an initialised sql.js module.
import WKB from 'ol/format/WKB'
import GeoJSON from 'ol/format/GeoJSON'
import proj4 from 'proj4'

const quote = name => `"${String(name).replace(/"/g, '""')}"`

function rows(db, sql, params) {
  const res = db.exec(sql, params)
  if (!res.length) return []
  const { columns, values } = res[0]
  return values.map(v => Object.fromEntries(columns.map((c, i) => [c, v[i]])))
}

// Feature tables in the file: [{ table, label, geomColumn, srsId, geometryType, count }]
export function featureLayers(db) {
  const list = rows(db, `
    select c.table_name as tbl, coalesce(nullif(c.identifier, ''), c.table_name) as label,
           g.column_name as geom, g.srs_id as srs, upper(g.geometry_type_name) as gtype
      from gpkg_contents c join gpkg_geometry_columns g on g.table_name = c.table_name
     where c.data_type = 'features' order by c.table_name`)
  return list.map(l => ({
    table: l.tbl, label: l.label, geomColumn: l.geom, srsId: l.srs, geometryType: l.gtype,
    count: rows(db, `select count(*) as n from ${quote(l.tbl)}`)[0].n,
  }))
}

// GeoPackage geometry blob = "GP" header (+ optional envelope) + standard WKB
function wkbOf(blob) {
  if (!blob || blob[0] !== 0x47 || blob[1] !== 0x50) return null
  const flags = blob[3]
  if ((flags >> 4) & 1) return null                       // empty geometry
  const envelope = [0, 32, 48, 48, 64][(flags >> 1) & 7] ?? 0
  return blob.slice(8 + envelope)
}

function transformer(db, srsId) {
  if (srsId === 4326 || srsId === 0 || srsId === -1 || srsId == null) return null
  const s = rows(db, 'select organization, organization_coordsys_id as code, definition from gpkg_spatial_ref_sys where srs_id = ?', [srsId])[0]
  if (!s) throw new Error(`the layer uses an unknown coordinate system (srs_id ${srsId})`)
  if (String(s.organization).toUpperCase() === 'EPSG' && Number(s.code) === 4326) return null
  let from
  try { from = proj4(s.definition) }
  catch { throw new Error(`the coordinate system ${s.organization}:${s.code} could not be read`) }
  const conv = proj4(from, 'EPSG:4326')
  const walk = c => (typeof c[0] === 'number' ? conv.forward([c[0], c[1]]) : c.map(walk))
  return g => ({ ...g, coordinates: walk(g.coordinates) })
}

// Returns { layers, layer, collection } where collection is a GeoJSON FeatureCollection in EPSG:4326
export function readGeoPackage(SQL, bytes, wantedTable) {
  const db = new SQL.Database(bytes)
  try {
    let layers
    try { layers = featureLayers(db) }
    catch { throw new Error('this is not a GeoPackage with feature layers') }
    if (!layers.length) throw new Error('the GeoPackage has no feature layers')
    // the chosen table, else the first polygon layer, else the first layer
    const layer = layers.find(l => l.table === wantedTable)
      || layers.find(l => /POLYGON|GEOMETRY/.test(l.geometryType || '')) || layers[0]
    const toWgs84 = transformer(db, layer.srsId)

    const res = db.exec(`select * from ${quote(layer.table)}`)
    const features = []
    if (res.length) {
      const { columns, values } = res[0]
      const pkInfo = rows(db, `pragma table_info(${quote(layer.table)})`).find(c => c.pk === 1)
      const skip = new Set([layer.geomColumn, pkInfo?.name])
      const wkb = new WKB(), gj = new GeoJSON()
      for (const v of values) {
        const props = {}
        let geometry = null
        columns.forEach((c, i) => {
          if (c === layer.geomColumn) {
            const raw = wkbOf(v[i])
            if (raw) geometry = gj.writeGeometryObject(wkb.readGeometry(raw))
          } else if (!skip.has(c) && !(v[i] instanceof Uint8Array)) {
            props[c] = v[i]
          }
        })
        if (!geometry) continue
        features.push({ type: 'Feature', properties: props, geometry: toWgs84 ? toWgs84(geometry) : geometry })
      }
    }
    return { layers, layer, collection: { type: 'FeatureCollection', features } }
  } finally {
    db.close()
  }
}
