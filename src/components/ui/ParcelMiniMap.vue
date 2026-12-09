<script setup>
// Field map beside a record: the selected field outlined (dashed), its neighbours shaded, plot numbers as labels.
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { Map as OlMap, View } from 'ol'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import GeoJSON from 'ol/format/GeoJSON'
import { Style, Fill, Stroke, Text } from 'ol/style'
import { fromLonLat } from 'ol/proj'
import 'ol/ol.css'
import { gisApi } from '@/services/api'
import { DEMO_MODE } from '@/demo/mockServer.js'
import { demoContextLayers, DEMO_CENTER } from '@/demo/basemap.js'
import { createBasemapLayers, setBasemap } from '@/components/map/basemaps.js'
import BasemapPicker from '@/components/map/BasemapPicker.vue'

const props = defineProps({
  parcelCode: { type: String, required: true },
  colorBy: { type: Function, default: null },   // optional (plotNo) => fill colour for neighbours
  basemap: { type: String, default: 'satellite' },
  neighbours: { type: Boolean, default: true },   // false: show only the selected field (verification view)
})
const bm = ref(props.basemap)
let bmLayers = null
watch(bm, k => bmLayers && setBasemap(bmLayers, k))
const PARCELS_LAYER_ID = import.meta.env.VITE_PARCELS_LAYER_ID || '17032f20-a7b8-4e25-afbe-09d34fec86de'

const el = ref(null)
const missing = ref(false)
let map = null, layer = null

function styleFor(feature, resolution) {
  const code = feature.getId()
  const selected = code === props.parcelCode
  const label = resolution < 6 ? new Text({
    text: String(code), font: `${selected ? 600 : 500} 11px Inter, sans-serif`,
    fill: new Fill({ color: selected ? '#0f172a' : '#ffffff' }),
    stroke: new Stroke({ color: selected ? '#ffffff' : 'rgba(15,23,42,0.6)', width: 3 }), overflow: true,
  }) : undefined
  if (selected) {
    return new Style({
      fill: new Fill({ color: props.neighbours ? 'rgba(241, 239, 232, 0.92)' : 'rgba(250, 204, 21, 0.10)' }),
      stroke: new Stroke({ color: '#2563eb', width: 2.5, lineDash: [7, 6] }),
      text: label, zIndex: 10,
    })
  }
  const outgrower = feature.get('kind') === 'outgrower'
  if (!props.neighbours) return new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.55)', width: 1 }) })
  return new Style({
    fill: new Fill({ color: outgrower ? '#9bbf72' : (props.colorBy?.(code) || '#3f7a12') }),
    stroke: new Stroke({ color: 'rgba(255,255,255,0.85)', width: 1 }),
    text: label,
  })
}

async function load() {
  try {
    const res = await gisApi.get(`/api/v1/data/${PARCELS_LAYER_ID}`)
    const fc = typeof res.data === 'string' ? JSON.parse(res.data) : res.data
    const fmt = new GeoJSON()
    const opts = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
    const features = fmt.readFeatures(fc, opts)
    if (DEMO_MODE) {
      try {
        const z = await gisApi.get('/api/v1/data/zone-fields')
        features.push(...fmt.readFeatures(z.data, opts))
      } catch { /* context only */ }
    }
    layer.getSource().clear()
    layer.getSource().addFeatures(features)
    const sel = layer.getSource().getFeatureById(props.parcelCode)
    missing.value = !sel
    if (sel) map.getView().fit(sel.getGeometry().getExtent(), { padding: [110, 110, 110, 110], maxZoom: 17, duration: 0 })
  } catch {
    missing.value = true
  }
}

onMounted(() => {
  layer = new VectorLayer({ source: new VectorSource(), style: styleFor, zIndex: 3 })
  bmLayers = createBasemapLayers(bm.value)
  map = new OlMap({
    target: el.value,
    layers: [...Object.values(bmLayers), ...(DEMO_MODE ? demoContextLayers() : []), layer],
    view: new View({ center: fromLonLat(DEMO_MODE ? DEMO_CENTER : [34.75, 0.3]), zoom: 13 }),
    controls: [],
  })
  load()
})
watch(() => props.parcelCode, load)
onBeforeUnmount(() => map?.setTarget(null))
</script>

<template>
  <div class="relative h-full min-h-[360px] overflow-hidden rounded-lg border border-slate-200 bg-[#e8eedf]">
    <div ref="el" class="absolute inset-0" />
    <BasemapPicker v-model="bm" />
    <div class="absolute bottom-2 left-2 flex items-center gap-3 rounded-md bg-white/90 px-2.5 py-1.5 text-xs text-slate-700 shadow-sm">
      <span class="flex items-center gap-1.5"><span class="h-3 w-3 rounded-sm border-2 border-dashed border-blue-600 bg-[#f1efe8]" />This field</span>
      <template v-if="neighbours">
        <span class="flex items-center gap-1.5"><span class="h-3 w-3 rounded-sm bg-[#3f7a12]" />Financed fields</span>
        <span class="flex items-center gap-1.5"><span class="h-3 w-3 rounded-sm bg-[#9bbf72]" />Other cane plots</span>
      </template>
    </div>
    <p v-if="missing" class="absolute inset-x-0 top-3 mx-auto w-fit rounded bg-white/90 px-3 py-1 text-xs text-slate-600">Boundary not mapped yet</p>
  </div>
</template>
