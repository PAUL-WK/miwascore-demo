// The same five basemaps as the river water-quality prototype (HydroLens / kenawrua-river-mapping)
import TileLayer from 'ol/layer/Tile'
import XYZ from 'ol/source/XYZ'

export const BASEMAPS = [
  { key: 'osm',          label: 'OpenStreetMap',  url: 'https://{a-c}.tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attributions: '© OpenStreetMap contributors' },
  { key: 'dark',         label: 'Dark',           url: 'https://{a-d}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png', maxZoom: 19, attributions: '© OpenStreetMap contributors © CARTO' },
  { key: 'satellite',    label: 'Satellite',      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxZoom: 19, attributions: 'Esri, Maxar, Earthstar Geographics' },
  { key: 'googleRoad',   label: 'Google Roadmap', url: 'https://mt{0-3}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}', maxZoom: 20, attributions: '© Google' },
  { key: 'googleHybrid', label: 'Google Hybrid',  url: 'https://mt{0-3}.google.com/vt/lyrs=y&hl=en&x={x}&y={y}&z={z}', maxZoom: 20, attributions: '© Google' },
]

// One tile layer per basemap; only the active one is visible
export function createBasemapLayers(active = 'osm') {
  const layers = {}
  for (const b of BASEMAPS) {
    layers[b.key] = new TileLayer({
      source: new XYZ({ url: b.url, maxZoom: b.maxZoom, attributions: b.attributions, crossOrigin: 'anonymous' }),
      visible: b.key === active,
      zIndex: -1,
    })
    layers[b.key].set('basemap', b.key)
  }
  return layers
}

export function setBasemap(layers, key) {
  for (const [k, l] of Object.entries(layers)) l.setVisible(k === key)
}
