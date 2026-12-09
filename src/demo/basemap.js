// Offline context for maps in demo mode: miller-zone outline and village labels.
// Hosts that block map tiles (e.g. sandboxed previews) still show where fields are.
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import Feature from 'ol/Feature'
import Point from 'ol/geom/Point'
import Polygon from 'ol/geom/Polygon'
import { fromLonLat } from 'ol/proj'
import { Style, Fill, Stroke, Text, Circle } from 'ol/style'

export const DEMO_CENTER = [34.49, 0.345]
export const MILL = [34.4889, 0.3356]

export const VILLAGES = [
  ['Mumias town', 34.4889, 0.3356, true], ['Shibale', 34.502, 0.348], ['Ekero', 34.476, 0.311],
  ['Lureko', 34.523, 0.371], ['Musanda', 34.458, 0.276], ['Matungu', 34.473, 0.393],
  ['Khalaba', 34.451, 0.365], ['Mayoni', 34.452, 0.418], ['Shianda', 34.528, 0.293],
]

// Rough outline of the demo catchment around Mumias Mill
export const ZONE = [
  [34.415, 0.250], [34.500, 0.235], [34.565, 0.265], [34.570, 0.340],
  [34.555, 0.400], [34.490, 0.450], [34.420, 0.445], [34.405, 0.360], [34.415, 0.250],
]

export function demoContextLayers() {
  const zone = new Feature({ geometry: new Polygon([ZONE.map(c => fromLonLat(c))]) })
  zone.setStyle(new Style({
    fill: new Fill({ color: 'rgba(214, 233, 198, 0.12)' }),
    stroke: new Stroke({ color: 'rgba(94, 128, 70, 0.7)', width: 1.5, lineDash: [6, 4] }),
  }))
  const villages = VILLAGES.map(([name, lon, lat, mill]) => {
    const f = new Feature({ geometry: new Point(fromLonLat([lon, lat])) })
    f.setStyle(new Style({
      image: new Circle({ radius: mill ? 5 : 3, fill: new Fill({ color: mill ? '#1f2937' : '#6b7280' }), stroke: new Stroke({ color: '#fff', width: 1.5 }) }),
      text: new Text({
        text: mill ? 'Mumias Mill' : name, offsetY: -12,
        font: `${mill ? 600 : 500} 12px Inter, sans-serif`,
        fill: new Fill({ color: '#374151' }), stroke: new Stroke({ color: '#fff', width: 3 }),
      }),
    }))
    return f
  })
  const layers = [
    new VectorLayer({ source: new VectorSource({ features: [zone] }), zIndex: 0 }),
    new VectorLayer({ source: new VectorSource({ features: villages }), zIndex: 5, declutter: true }),
  ]
  layers.forEach(l => l.set('demoContext', true))
  return layers
}
