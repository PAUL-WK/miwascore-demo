<script setup>
// Portfolio map over time: pick a view, play the monthly timeline, open the trend along the bottom.
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { Map as OlMap, View } from 'ol'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import GeoJSON from 'ol/format/GeoJSON'
import { Style, Fill, Stroke, Text, Circle as CircleStyle } from 'ol/style'
import Point from 'ol/geom/Point'
import { getCenter } from 'ol/extent'
import { fromLonLat } from 'ol/proj'
import { getVectorContext } from 'ol/render'
import 'ol/ol.css'
import { RefreshCw, X, Eye, FileText } from 'lucide-vue-next'
import { gisApi } from '@/services/api'
import { creditService } from '@/services/creditService'
import { DEMO_MODE } from '@/demo/mockServer.js'
import { demoContextLayers, DEMO_CENTER } from '@/demo/basemap.js'
import { kes } from '@/utils/format.js'
import { monthLabel } from '@/utils/monthly.js'
import { createBasemapLayers, setBasemap } from '@/components/map/basemaps.js'
import { buildCells, makePattern, cellValues, cellStyle } from '@/components/map/fieldCells.js'
import { HEALTH_GRADIENT, healthLabel, healthTone, healthColor } from '@/components/credit/healthScale.js'
import BasemapPicker from '@/components/map/BasemapPicker.vue'
import MapTimelineBar from '@/components/map/MapTimelineBar.vue'
import MapTrendPanel from '@/components/map/MapTrendPanel.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import { BTN_OUTLINE, BTN_PRIMARY } from '@/components/ui/styles.js'

const PARCELS_LAYER_ID = import.meta.env.VITE_PARCELS_LAYER_ID || '17032f20-a7b8-4e25-afbe-09d34fec86de'
const router = useRouter()

const VIEWS = [
  { value: 'health', label: 'Crop health' },
  { value: 'risk', label: 'Risk band' },
  { value: 'alerts', label: 'Covenant alerts' },
  { value: 'change', label: 'Health change' },
]
const view = ref('health')
const months = ref([])
const fields = ref([])
const idx = ref(0)
const trendOpen = ref(true)
const loading = ref(true)
const selected = ref(null) // parcel_id

// ── per month figures ───────────────────────────────────────────────────────
const bandOf = s => (s == null ? null : s >= 70 ? 'LOW' : s >= 40 ? 'MEDIUM' : 'HIGH')
function at(f, i) {
  const h = f.health[i]
  let prev = null
  for (let k = i - 1; k >= 0; k--) if (f.health[k] != null) { prev = f.health[k]; break }
  const change = h != null && prev != null ? h - prev : null
  const score = h != null && f.other_score != null ? Math.round((f.other_score + 0.4 * h) * 10) / 10 : null
  const alerts = []
  if (h != null && h < 50) alerts.push('Drought stress: crop health below 50')
  if (change != null && change <= -15) alerts.push(`Crop health drop: ${change} points in a month`)
  return { health: h, change, score, band: bandOf(score), alerts }
}
const now = computed(() => Object.fromEntries(fields.value.map(f => [f.parcel_id, at(f, idx.value)])))
const sel = computed(() => fields.value.find(f => f.parcel_id === selected.value) || null)

// ── map ─────────────────────────────────────────────────────────────────────
const el = ref(null)
const bm = ref('satellite')
let bmLayers = null
watch(bm, k => bmLayers && setBasemap(bmLayers, k))
let map = null, fieldLayer = null, cellLayer = null
const cellsBy = {}    // parcel_id → { cells, pattern }
const CLIP = new Style({ fill: new Fill({ color: '#000' }) })

const BAND_FILL = { LOW: 'rgba(22,128,61,0.55)', MEDIUM: 'rgba(234,179,8,0.6)', HIGH: 'rgba(220,38,38,0.6)' }
const CHANGE_FILL = c => (c == null ? 'rgba(148,163,184,0.4)' : c >= 10 ? 'rgba(21,94,51,0.65)' : c > -10 ? 'rgba(132,204,22,0.5)' : c > -25 ? 'rgba(234,88,12,0.6)' : 'rgba(153,27,27,0.7)')

const CELLS_BELOW = 4   // metres per pixel: show 10 m cells when zoomed in closer than this
function colourFor(n) {
  if (view.value === 'health') return n.health == null ? 'rgba(148,163,184,0.6)' : healthColor(n.health, 0.85)
  if (view.value === 'risk') return BAND_FILL[n.band] || 'rgba(148,163,184,0.6)'
  if (view.value === 'change') return CHANGE_FILL(n.change)
  return n.alerts.length ? 'rgba(220,38,38,0.85)' : 'rgba(255,255,255,0.85)'
}
function fieldStyle(f, res) {
  const id = f.getId()
  const n = now.value[id]
  const isSel = id === selected.value
  if (!n) return res < 12 ? new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.45)', width: 1 }) }) : null
  const alertText = view.value === 'alerts' && n.alerts.length
    ? new Text({ text: String(n.alerts.length), font: '600 11px Roboto, sans-serif', fill: new Fill({ color: '#fff' }), backgroundFill: new Fill({ color: '#b91c1c' }), padding: [1, 4, 1, 4], offsetY: res > CELLS_BELOW * 2 ? -14 : 0 })
    : undefined
  // zoomed out: a dot per field so every field is visible
  if (res > CELLS_BELOW * 2) {
    return new Style({
      geometry: new Point(getCenter(f.getGeometry().getExtent())),
      image: new CircleStyle({ radius: isSel ? 9 : 7, fill: new Fill({ color: colourFor(n) }), stroke: new Stroke({ color: isSel ? '#1e3a8a' : '#ffffff', width: isSel ? 3 : 1.5 }) }),
      text: alertText, zIndex: isSel ? 10 : 1,
    })
  }
  const stroke = new Stroke({ color: isSel ? '#1e3a8a' : 'rgba(255,255,255,0.9)', width: isSel ? 3 : 1.2 })
  const showCells = view.value === 'health' && res <= CELLS_BELOW
  return new Style({ fill: showCells ? undefined : new Fill({ color: colourFor(n) }), stroke, text: alertText })
}

function paintCells() {
  const show = view.value === 'health'
  cellLayer?.setVisible(show)
  cellLayer?.setMaxResolution(CELLS_BELOW)
  if (!show) return
  for (const f of fields.value) {
    const c = cellsBy[f.parcel_id]
    const h = f.health[idx.value]
    if (!c) continue
    if (h == null) { c.cells.forEach(x => x.feature.setStyle(null)); continue }
    const vals = cellValues(c.cells, c.pattern, h, idx.value)
    c.cells.forEach((x, i) => x.feature.setStyle(cellStyle(vals[i])))
  }
}
function repaint() { paintCells(); fieldLayer?.changed() }

async function load() {
  loading.value = true
  try {
    const [data, res] = await Promise.all([creditService.getMonthlyMapData(), gisApi.get(`/api/v1/data/${PARCELS_LAYER_ID}`)])
    months.value = data.months
    fields.value = data.fields
    idx.value = Math.max(0, data.months.length - 1)
    const fc = typeof res.data === 'string' ? JSON.parse(res.data) : res.data
    const fmt = new GeoJSON()
    const opts = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
    const feats = fmt.readFeatures(fc, opts)
    if (DEMO_MODE) {
      try { feats.push(...fmt.readFeatures((await gisApi.get('/api/v1/data/zone-fields')).data, opts)) } catch { /* context only */ }
    }
    fieldLayer.getSource().clear()
    fieldLayer.getSource().addFeatures(feats)
    const all = []
    for (const f of data.fields) {
      const feat = fieldLayer.getSource().getFeatureById(f.parcel_id)
      if (!feat) continue
      const cells = buildCells(feat.getGeometry())
      cellsBy[f.parcel_id] = { cells, pattern: makePattern(f.seed) }
      all.push(...cells.map(c => c.feature))
    }
    cellLayer.getSource().clear()
    cellLayer.getSource().addFeatures(all)
    const fin = data.fields.map(f => fieldLayer.getSource().getFeatureById(f.parcel_id)).filter(Boolean)
    if (fin.length) {
      const ext = new VectorSource({ features: fin }).getExtent()
      map.getView().fit(ext, { padding: [60, 60, 60, 60], maxZoom: 17, duration: 0 })
    }
    repaint()
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await nextTick()
  fieldLayer = new VectorLayer({ source: new VectorSource(), style: fieldStyle, zIndex: 4 })
  cellLayer = new VectorLayer({ source: new VectorSource(), zIndex: 3 })
  cellLayer.on('postrender', e => {   // clip cells to field boundaries
    const ctx = e.context, vc = getVectorContext(e)
    ctx.globalCompositeOperation = 'destination-in'
    vc.setStyle(CLIP)
    for (const id of Object.keys(cellsBy)) {
      const ft = fieldLayer.getSource().getFeatureById(id)
      if (ft) vc.drawGeometry(ft.getGeometry())
    }
    ctx.globalCompositeOperation = 'source-over'
  })
  bmLayers = createBasemapLayers(bm.value)
  map = new OlMap({
    target: el.value,
    layers: [...Object.values(bmLayers), ...(DEMO_MODE ? demoContextLayers() : []), cellLayer, fieldLayer],
    view: new View({ center: fromLonLat(DEMO_MODE ? DEMO_CENTER : [34.75, 0.3]), zoom: 13 }),
    controls: [],
  })
  map.on('singleclick', e => {
    const ft = map.forEachFeatureAtPixel(e.pixel, f => (now.value[f.getId()] ? f : undefined), { layerFilter: l => l === fieldLayer })
    selected.value = ft ? ft.getId() : null
  })
  map.on('pointermove', e => {
    const hit = map.forEachFeatureAtPixel(e.pixel, f => !!now.value[f.getId()], { layerFilter: l => l === fieldLayer })
    map.getTargetElement().style.cursor = hit ? 'pointer' : ''
  })
  await load()
})
onBeforeUnmount(() => map?.setTarget(null))

watch([idx, view], repaint)
watch(selected, () => fieldLayer?.changed())
watch(trendOpen, () => nextTick(() => map?.updateSize()))

// ── counts, legend, trend ───────────────────────────────────────────────────
const counts = computed(() => {
  const v = Object.values(now.value).filter(n => n.health != null)
  return {
    fields: v.length,
    avg: v.length ? Math.round(v.reduce((a, n) => a + n.health, 0) / v.length) : null,
    alerts: v.filter(n => n.alerts.length).length,
    high: v.filter(n => n.band === 'HIGH').length,
    falling: v.filter(n => n.change != null && n.change <= -10).length,
  }
})

const LEGENDS = {
  risk: [['rgba(22,128,61,0.8)', 'Low risk (70 and above)'], ['rgba(234,179,8,0.85)', 'Medium risk (40–69)'], ['rgba(220,38,38,0.85)', 'High risk (below 40)']],
  alerts: [['rgba(220,38,38,0.85)', 'Rule triggered this month'], ['rgba(255,255,255,0.9)', 'No alert']],
  change: [['rgba(21,94,51,0.85)', 'Up 10 or more'], ['rgba(132,204,22,0.8)', 'Within ±10'], ['rgba(234,88,12,0.85)', 'Down 10 to 25'], ['rgba(153,27,27,0.9)', 'Down more than 25']],
}

const series = (fn) => months.value.map((_, i) => fn(fields.value.map(f => at(f, i)).filter(n => n.health != null)))
const mean = (v, k) => { const x = v.map(n => n[k]).filter(y => y != null); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length * 10) / 10 : null }
// Trend: average of all fields by default; only the clicked field once one is selected
const trend = computed(() => {
  const one = sel.value ? months.value.map((_, i) => at(sel.value, i)) : null
  const id = sel.value?.parcel_id
  if (view.value === 'health') {
    return one
      ? { title: 'Crop health', yMax: 100, bands: true, series: [{ label: id, data: one.map(n => n.health), color: '#15803d' }] }
      : { title: 'Crop health, average of all fields', yMax: 100, bands: true, series: [{ label: 'Average', data: series(v => mean(v, 'health')), color: '#1e3a8a' }] }
  }
  if (view.value === 'risk') {
    return one
      ? { title: 'MiwaScore', yMax: 100, series: [{ label: id, data: one.map(n => n.score), color: '#15803d' }] }
      : {
          title: 'Fields by risk band', stacked: true, yTitle: 'Fields',
          series: [
            { label: 'Low', type: 'bar', stack: 'b', color: 'rgba(22,128,61,0.75)', data: series(v => v.filter(n => n.band === 'LOW').length) },
            { label: 'Medium', type: 'bar', stack: 'b', color: 'rgba(234,179,8,0.8)', data: series(v => v.filter(n => n.band === 'MEDIUM').length) },
            { label: 'High', type: 'bar', stack: 'b', color: 'rgba(220,38,38,0.8)', data: series(v => v.filter(n => n.band === 'HIGH').length) },
          ],
        }
  }
  if (view.value === 'alerts') {
    return one
      ? { title: 'Alert rules triggered', yMax: 3, yTitle: 'Rules', series: [{ label: id, type: 'bar', color: 'rgba(220,38,38,0.75)', data: one.map(n => n.alerts.length) }] }
      : { title: 'Fields with a covenant alert', yTitle: 'Fields', series: [{ label: 'Fields with an alert', type: 'bar', color: 'rgba(220,38,38,0.75)', data: series(v => v.filter(n => n.alerts.length).length) }] }
  }
  return one
    ? { title: 'Month-on-month health change', yMin: -40, yMax: 40, series: [{ label: id, data: one.map(n => n.change), color: '#15803d' }] }
    : { title: 'Month-on-month health change, average of all fields', yMin: -40, yMax: 40, series: [{ label: 'Average', data: series(v => mean(v, 'change')), color: '#1e3a8a' }] }
})
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader title="Risk Maps" subtitle="Financed fields month by month, from Sentinel-2 composites. Play the timeline to see how the portfolio changes.">
      <button :class="BTN_OUTLINE" @click="load"><RefreshCw class="h-4 w-4" :class="{ 'animate-spin': loading }" /> Refresh</button>
    </UiPageHeader>

    <div class="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div class="px-4 pt-2"><UiTabs v-model="view" :tabs="VIEWS" /></div>

      <div class="flex flex-col" style="height: calc(100vh - 250px); min-height: 560px">
        <div class="relative flex-1 bg-[#e8eedf]">
          <div ref="el" class="absolute inset-0" />
          <BasemapPicker v-model="bm" position="top-left" />

          <div v-if="loading" class="absolute inset-0 z-20 grid place-items-center bg-white/70 text-sm text-slate-600">Loading monthly composites…</div>

          <!-- month summary -->
          <div v-if="months.length" class="absolute right-2 top-2 z-10 rounded-md bg-white/95 px-3 py-2 text-sm shadow-sm">
            <p class="font-medium text-slate-900">{{ monthLabel(months[idx]) }}</p>
            <p class="text-xs text-slate-600">
              {{ counts.fields }} fields · average health {{ counts.avg }}
              <template v-if="view === 'risk'"> · {{ counts.high }} high risk</template>
              <template v-else-if="view === 'alerts'"> · {{ counts.alerts }} with alerts</template>
              <template v-else-if="view === 'change'"> · {{ counts.falling }} falling</template>
            </p>
          </div>

          <!-- selected field -->
          <div v-if="sel" class="absolute right-2 top-[70px] z-10 w-72 rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-md">
            <div class="mb-2 flex items-start justify-between gap-2">
              <div>
                <p class="font-medium text-slate-900">{{ sel.parcel_id }}</p>
                <p class="text-xs text-slate-600">{{ sel.farmer_name || 'Unassigned' }} · {{ sel.village }} · {{ sel.area_ha }} ha</p>
              </div>
              <button class="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Close" @click="selected = null"><X class="h-4 w-4" /></button>
            </div>
            <dl class="space-y-1">
              <div class="flex justify-between"><dt class="text-slate-600">Crop health</dt><dd class="flex items-center gap-2 tabular-nums">{{ now[sel.parcel_id].health ?? 'N/A' }} <UiStatusPill v-if="now[sel.parcel_id].health != null" :tone="healthTone(now[sel.parcel_id].health)" :label="healthLabel(now[sel.parcel_id].health)" /></dd></div>
              <div class="flex justify-between"><dt class="text-slate-600">Change from last month</dt><dd class="tabular-nums">{{ now[sel.parcel_id].change == null ? 'N/A' : (now[sel.parcel_id].change > 0 ? '+' : '') + now[sel.parcel_id].change }}</dd></div>
              <div class="flex justify-between"><dt class="text-slate-600">MiwaScore</dt><dd class="tabular-nums">{{ now[sel.parcel_id].score ?? 'N/A' }}</dd></div>
              <div v-if="sel.exposure_kes" class="flex justify-between"><dt class="text-slate-600">Loan</dt><dd class="tabular-nums">{{ kes(sel.exposure_kes) }}</dd></div>
            </dl>
            <ul v-if="now[sel.parcel_id].alerts.length" class="mt-2 space-y-1">
              <li v-for="a in now[sel.parcel_id].alerts" :key="a" class="rounded bg-red-50 px-2 py-1 text-xs text-red-700">{{ a }}</li>
            </ul>
            <div class="mt-3 flex gap-2">
              <button :class="BTN_OUTLINE" class="flex-1 !py-1.5 text-sm" @click="router.push(`/parcel-${sel.parcel_id}?tab=health`)"><Eye class="h-4 w-4" /> View field</button>
              <button v-if="sel.loan_id" :class="BTN_PRIMARY" class="flex-1 !py-1.5 text-sm" @click="router.push(`/loan-${sel.loan_id}`)"><FileText class="h-4 w-4" /> View loan</button>
            </div>
          </div>

          <!-- legend -->
          <div class="absolute bottom-2 left-2 z-10 rounded-md bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-sm">
            <template v-if="view === 'health'">
              <p class="mb-1 font-medium text-slate-800">Crop health, 10 m cells</p>
              <div class="h-2.5 w-[220px] rounded-sm" :style="{ background: HEALTH_GRADIENT }" />
              <div class="mt-1 flex justify-between"><span>0 Poor</span><span>50</span><span>70</span><span>100 Good</span></div>
            </template>
            <template v-else>
              <div v-for="[c, l] in LEGENDS[view]" :key="l" class="flex items-center gap-2 py-0.5">
                <span class="h-3 w-3 rounded-sm border border-slate-300" :style="{ background: c }" />{{ l }}
              </div>
            </template>
            <p class="mt-1 text-slate-500">Zoom in to see each field's 10 m cells. Click a field for details.</p>
          </div>
        </div>

        <MapTrendPanel
          v-if="trendOpen && months.length"
          :title="trend.title" :months="months" :series="trend.series" :index="idx"
          :y-min="trend.yMin ?? 0" :y-max="trend.yMax ?? null" :y-title="trend.yTitle || ''" :bands="!!trend.bands" :stacked="!!trend.stacked"
          :chip="sel ? sel.parcel_id : ''"
          @select="i => (idx = i)" @close="trendOpen = false" @clear="selected = null"
        />
        <MapTimelineBar v-if="months.length" v-model="idx" v-model:trend="trendOpen" :months="months" />
      </div>
    </div>
  </div>
</template>
