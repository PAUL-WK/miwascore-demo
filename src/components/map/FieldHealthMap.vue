<script setup>
// Crop health map for one field: 10 m cells coloured by the monthly composite, with the timeline underneath.
import { ref, onMounted, onBeforeUnmount, watch, computed } from 'vue'
import { Map as OlMap, View } from 'ol'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import GeoJSON from 'ol/format/GeoJSON'
import { Style, Fill, Stroke } from 'ol/style'
import { fromLonLat } from 'ol/proj'
import { getVectorContext } from 'ol/render'
import 'ol/ol.css'
import { gisApi } from '@/services/api'
import { DEMO_MODE } from '@/demo/mockServer.js'
import { demoContextLayers, DEMO_CENTER } from '@/demo/basemap.js'
import { monthLabel } from '@/utils/monthly.js'
import { createBasemapLayers, setBasemap } from './basemaps.js'
import { buildCells, makePattern, cellValues, cellStyle } from './fieldCells.js'
import BasemapPicker from './BasemapPicker.vue'
import MapTimelineBar from './MapTimelineBar.vue'
import { HEALTH_GRADIENT } from '@/components/credit/healthScale.js'

const props = defineProps({
  parcelCode: { type: String, required: true },
  months: { type: Array, default: () => [] },   // monthly composites from toMonthly()
  seed: { type: Number, default: 1 },
  index: { type: Number, default: 0 },
  mode: { type: String, default: 'health' },    // health | ndre | cvi
})
const emit = defineEmits(['update:index'])
const PARCELS_LAYER_ID = import.meta.env.VITE_PARCELS_LAYER_ID || '17032f20-a7b8-4e25-afbe-09d34fec86de'

const bm = ref('satellite')
let bmLayers = null
watch(bm, k => bmLayers && setBasemap(bmLayers, k))

const el = ref(null)
const missing = ref(false)
let map = null, fieldLayer = null, cellLayer = null, fieldGeom = null
let cells = []
const CLIP = new Style({ fill: new Fill({ color: '#000' }) })

const month = computed(() => props.months[props.index] || null)
const monthKeys = computed(() => props.months.map(m => m.key))
const scoreKey = computed(() => (props.mode === 'ndre' ? 'ndre_score' : props.mode === 'cvi' ? 'cvi_score' : 'health'))
const title = computed(() => ({ health: 'Crop health', ndre: 'NDRE score', cvi: 'CVI score' })[props.mode])

const fieldStyle = f => f.getId() === props.parcelCode
  ? new Style({ stroke: new Stroke({ color: '#ffffff', width: 2.5 }) })
  : new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.5)', width: 1 }) })

let pattern = makePattern(props.seed)
function paint() {
  if (!cells.length || !month.value) return
  const vals = cellValues(cells, pattern, month.value[scoreKey.value], props.index)
  cells.forEach((c, i) => c.feature.setStyle(cellStyle(vals[i])))
}

async function load() {
  try {
    const res = await gisApi.get(`/api/v1/data/${PARCELS_LAYER_ID}`)
    const fc = typeof res.data === 'string' ? JSON.parse(res.data) : res.data
    const fmt = new GeoJSON()
    const opts = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
    const features = fmt.readFeatures(fc, opts)
    if (DEMO_MODE) {
      try { features.push(...fmt.readFeatures((await gisApi.get('/api/v1/data/zone-fields')).data, opts)) } catch { /* context only */ }
    }
    fieldLayer.getSource().clear()
    fieldLayer.getSource().addFeatures(features)
    const sel = fieldLayer.getSource().getFeatureById(props.parcelCode)
    missing.value = !sel
    if (!sel) return
    fieldGeom = sel.getGeometry()
    cells = buildCells(fieldGeom)
    cellLayer.getSource().clear()
    cellLayer.getSource().addFeatures(cells.map(c => c.feature))
    map.getView().fit(fieldGeom.getExtent(), { padding: [80, 80, 80, 80], maxZoom: 18, duration: 0 })
    paint()
  } catch {
    missing.value = true
  }
}

watch(() => props.seed, s => { pattern = makePattern(s); paint() })
watch(() => [props.index, props.mode, props.months], paint)
watch(() => props.parcelCode, load)

onMounted(() => {
  fieldLayer = new VectorLayer({ source: new VectorSource(), style: fieldStyle, zIndex: 4 })
  cellLayer = new VectorLayer({ source: new VectorSource(), zIndex: 3 })
  cellLayer.on('postrender', e => {   // keep the cells inside the field boundary
    if (!fieldGeom) return
    const ctx = e.context, vc = getVectorContext(e)
    ctx.globalCompositeOperation = 'destination-in'
    vc.setStyle(CLIP); vc.drawGeometry(fieldGeom)
    ctx.globalCompositeOperation = 'source-over'
  })
  bmLayers = createBasemapLayers(bm.value)
  map = new OlMap({
    target: el.value,
    layers: [...Object.values(bmLayers), ...(DEMO_MODE ? demoContextLayers() : []), cellLayer, fieldLayer],
    view: new View({ center: fromLonLat(DEMO_MODE ? DEMO_CENTER : [34.75, 0.3]), zoom: 15 }),
    controls: [],
  })
  load()
})
onBeforeUnmount(() => map?.setTarget(null))
</script>

<template>
  <div class="flex h-full min-h-[420px] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
    <div class="relative flex-1 bg-[#e8eedf]">
      <div ref="el" class="absolute inset-0" />
      <BasemapPicker v-model="bm" />
      <div v-if="month" class="absolute left-2 top-2 rounded-md bg-white/95 px-3 py-1.5 shadow-sm">
        <p class="text-sm font-medium text-slate-900">{{ title }} · {{ month[scoreKey] }}</p>
        <p class="text-xs text-slate-600">{{ monthLabel(month.key) }} · {{ month.passes }} clear pass{{ month.passes === 1 ? '' : 'es' }} · 10 m cells</p>
      </div>
      <div class="absolute bottom-2 left-2 w-[230px] rounded-md bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-sm">
        <div class="h-2.5 w-full rounded-sm" :style="{ background: HEALTH_GRADIENT }" />
        <div class="mt-1 flex justify-between"><span>0 Poor</span><span>50</span><span>70</span><span>100 Good</span></div>
      </div>
      <p v-if="missing" class="absolute inset-x-0 top-14 mx-auto w-fit rounded bg-white/90 px-3 py-1 text-xs text-slate-600">Boundary not mapped yet</p>
    </div>
    <MapTimelineBar v-if="monthKeys.length" :months="monthKeys" :model-value="index" @update:model-value="i => emit('update:index', i)" />
  </div>
</template>
