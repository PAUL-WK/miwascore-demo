<script setup>
// New field check.
// 1. Bring in fields: drop a KML / KMZ / GeoJSON (one or many fields) or draw one on the map.
// 2. Save each field: a dialog asks for what the farmer declares.
// 3. Verify: run the four steps one at a time and read each result, or run them all, for one field or every field.
import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick, markRaw } from 'vue'
import { useRouter } from 'vue-router'
import { Map as OlMap, View } from 'ol'
import Feature from 'ol/Feature'
import Collection from 'ol/Collection'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import GeoJSON from 'ol/format/GeoJSON'
import KML from 'ol/format/KML'
import Polygon from 'ol/geom/Polygon'
import Draw from 'ol/interaction/Draw'
import Modify from 'ol/interaction/Modify'
import { Style, Fill, Stroke, Text } from 'ol/style'
import { fromLonLat, toLonLat } from 'ol/proj'
import { getArea, getDistance } from 'ol/sphere'
import { getCenter, intersects as extentsIntersect } from 'ol/extent'
import 'ol/ol.css'
import { unzipSync, strFromU8 } from 'fflate'
import { ArrowLeft, Upload, PenLine, Save, Play, Check, AlertTriangle, X, Loader2, Eye, Trash2, Lock } from 'lucide-vue-next'
import { gisApi } from '@/services/api'
import { creditService } from '@/services/creditService'
import { DEMO_MODE } from '@/demo/mockServer.js'
import { demoContextLayers, DEMO_CENTER, MILL, VILLAGES, ZONE } from '@/demo/basemap.js'
import { kes, fmtDate } from '@/utils/format.js'
import { createBasemapLayers, setBasemap } from '@/components/map/basemaps.js'
import BasemapPicker from '@/components/map/BasemapPicker.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiSectionCard from '@/components/ui/UiSectionCard.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'

const router = useRouter()
const PARCELS_LAYER_ID = import.meta.env.VITE_PARCELS_LAYER_ID || '17032f20-a7b8-4e25-afbe-09d34fec86de'
const STORE_KEY = 'agrisense-field-checks-v1'
const INPUT = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-[15px] text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100'
const VARIETIES = ['CO 421', 'CO 945', 'KEN 83-737', 'N14', 'D 8484']
const CYCLES = [{ v: 0, l: 'Plant crop' }, { v: 1, l: 'Ratoon 1' }, { v: 2, l: 'Ratoon 2' }, { v: 3, l: 'Ratoon 3' }, { v: 4, l: 'Ratoon 4' }]
const SUB_COUNTIES = ['Mumias East', 'Mumias West', 'Matungu', 'Butere']
const STEP_DEFS = [
  { key: 'verify', title: 'Verify', text: 'Location, cane, acreage and crop age' },
  { key: 'track', title: 'Track record', text: 'Past harvests vs weighbridge' },
  { key: 'size', title: 'Size and monitor', text: 'Loan limit and alert rules' },
  { key: 'recover', title: 'Recover', text: 'Harvest timing and check-off' },
]
const STATUS = { PASS: { tone: 'green', label: 'Passed', circle: 'border-green-600 bg-green-600 text-white' }, REVIEW: { tone: 'amber', label: 'Review', circle: 'border-amber-500 bg-amber-500 text-white' }, FAIL: { tone: 'red', label: 'Failed', circle: 'border-red-600 bg-red-600 text-white' } }
const RESULT = { VERIFIED: { tone: 'green', label: 'Verified' }, VERIFIED_WITH_FLAGS: { tone: 'amber', label: 'Verified with flags' }, NOT_VERIFIED: { tone: 'red', label: 'Not verified' } }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const OPTS = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }

// ── fields on this page ─────────────────────────────────────────────────────
let nextId = 1
const fields = ref([])   // { uid, name, source, feature, areaHa, lat, lon, status: draft|saving|saved, parcelId, decl, prefill, v, location, done, running, runningStep }
const selectedUid = ref(null)
const sel = computed(() => fields.value.find(f => f.uid === selectedUid.value) || null)
const drafts = computed(() => fields.value.filter(f => f.status === 'draft'))
const saved = computed(() => fields.value.filter(f => f.status === 'saved'))
const pendingRuns = computed(() => saved.value.filter(f => f.done < 4))
const busy = ref(false)

function persist() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(saved.value.map(f => ({ parcelId: f.parcelId, name: f.name, source: f.source, done: f.done, decl: f.decl })))) } catch { /* private mode */ }
}

// ── map ─────────────────────────────────────────────────────────────────────
const el = ref(null)
const bm = ref('satellite')
let bmLayers = null, map = null, draw = null
const fieldSource = new VectorSource()
const otherSource = new VectorSource()
const draftFeatures = new Collection()
const drawing = ref(false)
const dragging = ref(false)
const fileError = ref('')
const fileInput = ref(null)
const zoneGeom = new Polygon([ZONE.map(c => fromLonLat(c))])

function fieldStyle(ft) {
  const f = fields.value.find(x => x.uid === ft.get('uid'))
  if (!f) return null
  const isSel = f.uid === selectedUid.value
  const res = fieldResult(f)
  const colour = f.status === 'draft' ? '#ea580c' : res ? { VERIFIED: '#16a34a', VERIFIED_WITH_FLAGS: '#d97706', NOT_VERIFIED: '#dc2626' }[res] : '#2563eb'
  return [
    new Style({ fill: new Fill({ color: isSel ? 'rgba(250,204,21,0.22)' : 'rgba(255,255,255,0.12)' }), stroke: new Stroke({ color: '#ffffff', width: isSel ? 5 : 3.5 }) }),
    new Style({
      stroke: new Stroke({ color: colour, width: isSel ? 3 : 2, lineDash: f.status === 'draft' ? [8, 6] : undefined }),
      text: new Text({ text: f.parcelId || f.name, font: '600 12px Roboto, sans-serif', fill: new Fill({ color: '#0f172a' }), stroke: new Stroke({ color: '#fff', width: 3 }), overflow: true }),
    }),
  ]
}
const repaint = () => fieldSource.changed()

function describe(f) {
  const g = f.feature.getGeometry()
  const [lon, lat] = toLonLat(getCenter(g.getExtent()))
  f.areaHa = Math.round(getArea(g) / 100) / 100
  f.lon = lon; f.lat = lat
}
function makeField(geom, extra) {
  const uid = nextId++
  const feature = markRaw(new Feature({ geometry: geom, uid }))
  const f = reactive({ uid, feature, decl: null, prefill: {}, v: null, location: null, done: 0, running: false, runningStep: -1, parcelId: null, ...extra })
  describe(f)
  fields.value.push(f)
  fieldSource.addFeature(feature)
  return f
}
function addDraft(geom, name, source, props = {}) {
  const f = makeField(geom, { name, source, status: 'draft', prefill: props })
  draftFeatures.push(f.feature)
  return f
}
function zoomTo(list) {
  const ext = new VectorSource({ features: list.map(f => f.feature) }).getExtent()
  if (isFinite(ext[0])) map.getView().fit(ext, { padding: [80, 80, 80, 80], maxZoom: 18, duration: 300 })
}
function select(f, zoom = false) { selectedUid.value = f.uid; repaint(); if (zoom) zoomTo([f]) }

// ── bring in fields ─────────────────────────────────────────────────────────
function polygonsOf(g) {
  if (!g) return []
  const t = g.getType()
  if (t === 'Polygon') return [g]
  if (t === 'MultiPolygon') return g.getPolygons()
  if (t === 'GeometryCollection') return g.getGeometries().flatMap(polygonsOf)
  return []
}
async function readFile(file) {
  fileError.value = ''
  const ext = file.name.split('.').pop().toLowerCase()
  try {
    let feats
    if (ext === 'kml') feats = new KML({ extractStyles: false }).readFeatures(await file.text(), OPTS)
    else if (ext === 'kmz') {
      const files = unzipSync(new Uint8Array(await file.arrayBuffer()))
      const kmlName = Object.keys(files).find(n => n.toLowerCase().endsWith('.kml'))
      if (!kmlName) throw new Error('no KML inside this KMZ')
      feats = new KML({ extractStyles: false }).readFeatures(strFromU8(files[kmlName]), OPTS)
    } else if (ext === 'geojson' || ext === 'json') feats = new GeoJSON().readFeatures(await file.text(), OPTS)
    else { fileError.value = 'Use a .kml, .kmz or .geojson file.'; return }

    const added = []
    feats.forEach((ft, i) => {
      const props = ft.getProperties()
      polygonsOf(ft.getGeometry()).forEach((poly, j, all) => {
        const base = props.name || props.Name || props.plot_name || `${file.name.replace(/\.\w+$/, '')} ${i + 1}`
        added.push(addDraft(poly, all.length > 1 ? `${base} (${j + 1})` : String(base), file.name, props))
      })
    })
    if (!added.length) { fileError.value = `No field boundaries (polygons) found in ${file.name}.`; return }
    select(added[0])
    zoomTo(added)
    stopDraw()
  } catch (e) {
    fileError.value = `Could not read ${file.name}: ${e.message}`
  }
}
function onDrop(e) { dragging.value = false; [...(e.dataTransfer?.files || [])].forEach(readFile) }
function onPick(e) { [...(e.target.files || [])].forEach(readFile); e.target.value = '' }

function startDraw() {
  stopDraw()
  fileError.value = ''
  draw = new Draw({ source: new VectorSource(), type: 'Polygon' })
  draw.on('drawend', ev => setTimeout(() => {
    const f = addDraft(ev.feature.getGeometry(), `Drawn field ${fields.value.length + 1}`, 'Drawn on map')
    select(f)
    stopDraw()
  }))
  map.addInteraction(draw)
  drawing.value = true
}
function stopDraw() { if (draw) map.removeInteraction(draw); draw = null; drawing.value = false }

function removeField(f) {
  fieldSource.removeFeature(f.feature)
  draftFeatures.remove(f.feature)
  fields.value = fields.value.filter(x => x.uid !== f.uid)
  if (selectedUid.value === f.uid) selectedUid.value = fields.value[0]?.uid ?? null
  persist()
}

// ── save dialog ─────────────────────────────────────────────────────────────
const dialog = ref(null)   // { field, queue }
const form = reactive({})
const formError = ref('')
function pick(props, ...keys) {
  for (const k of Object.keys(props || {})) if (keys.includes(k.toLowerCase().replace(/[\s-]/g, '_'))) return props[k]
  return ''
}
function openSave(f, queue = []) {
  const p = f.prefill || {}
  Object.assign(form, {
    farmer_name: pick(p, 'farmer', 'farmer_name', 'owner', 'grower'),
    phone: pick(p, 'phone', 'phone_number', 'mobile'),
    village: pick(p, 'village', 'location'),
    sub_county: pick(p, 'sub_county', 'subcounty') || 'Mumias East',
    plot_name: f.name,
    declared_area_ha: pick(p, 'declared_area_ha', 'declared_area', 'area_ha', 'area') || '',
    crop_cycle: Number(pick(p, 'crop_cycle', 'ratoon')) || 1,
    start_date: pick(p, 'start_date', 'planting_date', 'last_cut_date') || '',
    variety: pick(p, 'variety') || 'CO 421',
    outgrower_account: pick(p, 'outgrower_account', 'account', 'account_no') || '',
  })
  formError.value = ''
  select(f)
  dialog.value = { field: f, queue }
}
function saveAll() { if (drafts.value.length) openSave(drafts.value[0], drafts.value.slice(1)) }
const SAMPLE_NAMES = ['Grace Wanjala', 'Peter Otieno', 'Mary Makokha', 'John Wekesa', 'Agnes Nafula', 'Samuel Barasa']
const SAMPLE_AREA = [1.05, 0.98, 1.3, 1.02, 1.12, 0.95]
function sampleValues() {
  const f = dialog.value?.field
  const k = (f.uid - 1) % SAMPLE_NAMES.length
  Object.assign(form, {
    farmer_name: form.farmer_name || SAMPLE_NAMES[k], phone: form.phone || '0712 345 678', village: form.village || nearestVillage(f).name,
    declared_area_ha: form.declared_area_ha || Math.round(f.areaHa * SAMPLE_AREA[k] * 100) / 100,
    start_date: form.start_date || new Date(Date.now() - 200 * 86400000).toISOString().slice(0, 10),
    outgrower_account: form.outgrower_account || 'MSC-' + (204000 + f.uid * 17),
  })
}
const formMissing = computed(() => {
  const m = []
  if (!String(form.farmer_name || '').trim()) m.push('farmer name')
  if (!String(form.village || '').trim()) m.push('village')
  if (!(Number(form.declared_area_ha) > 0)) m.push('declared area')
  if (!form.start_date) m.push(Number(form.crop_cycle) === 0 ? 'planting date' : 'last cut date')
  return m
})
async function submitSave(next) {
  if (formMissing.value.length) { formError.value = `Fill in: ${formMissing.value.join(', ')}`; return }
  const { field: f, queue } = dialog.value
  f.status = 'saving'
  try {
    const geometry = new GeoJSON().writeGeometryObject(f.feature.getGeometry(), { ...OPTS, decimals: 7 })
    const decl = { ...form, declared_area_ha: Number(form.declared_area_ha), crop_cycle: Number(form.crop_cycle) }
    const { parcel_id } = await creditService.createFieldCheck(geometry, decl)
    Object.assign(f, { status: 'saved', parcelId: parcel_id, decl, name: form.plot_name || f.name })
    draftFeatures.remove(f.feature)
    repaint(); persist()
    if (next && queue.length) openSave(queue[0], queue.slice(1))
    else dialog.value = null
  } catch (e) {
    f.status = 'draft'
    formError.value = e.message
  }
}

// ── location checks (step 1) ────────────────────────────────────────────────
function nearestVillage(f) {
  let best = null
  for (const [name, lon, lat] of VILLAGES) {
    const d = getDistance([f.lon, f.lat], [lon, lat])
    if (!best || d < best.d) best = { name: name === 'Mumias town' ? 'Mumias' : name, d }
  }
  return best
}
function overlapsWith(f) {
  const g = f.feature.getGeometry()
  const ext = g.getExtent()
  const pts = g.getCoordinates()[0]
  const hits = []
  for (const o of otherSource.getFeatures()) {
    if (o.getId() === f.parcelId) continue
    const og = o.getGeometry()
    if (!og || !extentsIntersect(ext, og.getExtent())) continue
    const opts = og.getType() === 'Polygon' ? og.getCoordinates()[0] : []
    if (pts.some(c => og.intersectsCoordinate(c)) || opts.some(c => g.intersectsCoordinate(c)) || og.intersectsCoordinate(getCenter(ext))) hits.push(o.getId())
  }
  return hits
}
function locationOf(f) {
  const v = nearestVillage(f)
  return {
    inZone: zoneGeom.intersectsCoordinate(fromLonLat([f.lon, f.lat])),
    village: v.name, villageKm: (v.d / 1000).toFixed(1),
    millKm: (getDistance([f.lon, f.lat], MILL) / 1000).toFixed(1),
    overlaps: overlapsWith(f),
  }
}

// ── running steps ───────────────────────────────────────────────────────────
async function runStep(f, i) {
  if (f.running || i !== f.done) return
  f.running = true; f.runningStep = i
  try {
    if (!f.v) f.v = await creditService.getFieldVerification(f.parcelId)
    if (i === 0) f.location = locationOf(f)
    await sleep(busy.value ? 500 : 1100)
    f.done = i + 1
    repaint(); persist()
  } finally {
    f.running = false; f.runningStep = -1
  }
}
async function runAllSteps(f) { while (f.done < 4) await runStep(f, f.done) }
async function runAllFields() {
  busy.value = true
  try { for (const f of pendingRuns.value) { select(f); await runAllSteps(f) } } finally { busy.value = false }
}
function stepStatus(f, key) {
  if (!f.v) return null
  const s = f.v.steps[key].status
  if (key === 'verify' && f.location && s === 'PASS' && (f.location.overlaps.length || !f.location.inZone)) return 'REVIEW'
  return s
}
function stepFlags(f, key) {
  const flags = [...(f.v?.steps[key].flags || [])]
  if (key === 'verify' && f.location) {
    if (!f.location.inZone) flags.unshift('Field is outside the Mumias miller zone')
    if (f.location.overlaps.length) flags.unshift(`Boundary overlaps registered field ${f.location.overlaps.join(', ')}`)
  }
  return flags
}
function fieldResult(f) {
  if (f.done < 4 || !f.v) return null
  const all = STEP_DEFS.map(s => stepStatus(f, s.key))
  return all.includes('FAIL') ? 'NOT_VERIFIED' : all.includes('REVIEW') ? 'VERIFIED_WITH_FLAGS' : 'VERIFIED'
}
function rowOptions(f) {
  if (f.status === 'draft') return [
    { label: 'Save field', icon: Save, onClick: () => openSave(f) },
    { label: 'Show on map', icon: Eye, onClick: () => select(f, true) },
    { label: 'Remove', icon: Trash2, onClick: () => removeField(f) },
  ]
  return [
    ...(f.done < 4 ? [
      { label: `Run step ${f.done + 1}`, icon: Play, onClick: () => { select(f); runStep(f, f.done) } },
      { label: 'Run all steps', icon: Play, onClick: () => { select(f); runAllSteps(f) } },
    ] : []),
    { label: 'Show on map', icon: Eye, onClick: () => select(f, true) },
    { label: 'Open full verification', icon: Eye, onClick: () => router.push(`/verify-${f.parcelId}`) },
    { label: 'Remove from this list', icon: Trash2, onClick: () => removeField(f) },
  ]
}

// ── set up ──────────────────────────────────────────────────────────────────
onMounted(async () => {
  bmLayers = createBasemapLayers(bm.value)
  map = new OlMap({
    target: el.value,
    layers: [
      ...Object.values(bmLayers), ...(DEMO_MODE ? demoContextLayers() : []),
      new VectorLayer({ source: otherSource, style: new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.6)', width: 1 }) }), zIndex: 2 }),
      new VectorLayer({ source: fieldSource, style: fieldStyle, zIndex: 5 }),
    ],
    view: new View({ center: fromLonLat(DEMO_MODE ? DEMO_CENTER : [34.49, 0.33]), zoom: 16.5 }),
    controls: [],
  })
  const modify = new Modify({ features: draftFeatures })
  modify.on('modifyend', () => fields.value.forEach(f => f.status === 'draft' && describe(f)))
  map.addInteraction(modify)
  map.on('singleclick', e => {
    if (drawing.value) return
    const ft = map.forEachFeatureAtPixel(e.pixel, x => x, { layerFilter: l => l.getSource() === fieldSource })
    const f = ft && fields.value.find(x => x.uid === ft.get('uid'))
    if (f) select(f)
  })
  try {   // registered fields, for reference and the overlap check
    const fmt = new GeoJSON()
    const res = await gisApi.get(`/api/v1/data/${PARCELS_LAYER_ID}`)
    otherSource.addFeatures(fmt.readFeatures(typeof res.data === 'string' ? JSON.parse(res.data) : res.data, OPTS))
    if (DEMO_MODE) otherSource.addFeatures(fmt.readFeatures((await gisApi.get('/api/v1/data/zone-fields')).data, OPTS))
  } catch { /* reference only */ }
  try {   // fields saved earlier on this page
    const stored = JSON.parse(localStorage.getItem(STORE_KEY) || '[]')
    for (const s of stored) {
      const ft = otherSource.getFeatureById(s.parcelId)
      if (!ft) continue
      const f = makeField(ft.getGeometry().clone(), { name: s.name, source: s.source, status: 'saved', parcelId: s.parcelId, decl: s.decl || null, done: s.done })
      if (s.done > 0) { f.v = await creditService.getFieldVerification(s.parcelId).catch(() => null); f.location = locationOf(f) }
    }
    if (fields.value.length) { select(fields.value[fields.value.length - 1]); await nextTick(); zoomTo(fields.value) }
  } catch { /* nothing stored */ }
})
onBeforeUnmount(() => map?.setTarget(null))
const changeBm = k => bmLayers && setBasemap(bmLayers, k)
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader title="New Field Check" subtitle="Add fields from a KML file or by drawing, save each with the farmer's declaration, then run the checks step by step.">
      <button :class="BTN_OUTLINE" @click="router.push('/verify')"><ArrowLeft class="h-4 w-4" /> Field Verification</button>
    </UiPageHeader>

    <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <div class="min-w-0 space-y-4">
        <!-- fields list -->
        <section class="rounded-lg border border-slate-200 bg-white">
          <header class="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
            <h2 class="mr-auto text-[15px] font-medium text-brand-700">Fields <span class="ml-1 text-xs text-slate-500">{{ fields.length }}</span></h2>
            <button :class="BTN_OUTLINE" @click="fileInput.click()"><Upload class="h-4 w-4" /> Upload KML</button>
            <button :class="drawing ? BTN_PRIMARY : BTN_OUTLINE" @click="drawing ? stopDraw() : startDraw()"><PenLine class="h-4 w-4" /> {{ drawing ? 'Cancel drawing' : 'Draw field' }}</button>
            <button v-if="drafts.length" :class="BTN_OUTLINE" @click="saveAll"><Save class="h-4 w-4" /> Save {{ drafts.length > 1 ? `all ${drafts.length}` : 'field' }}</button>
            <button :class="BTN_PRIMARY" :disabled="!pendingRuns.length || busy" @click="runAllFields">
              <Loader2 v-if="busy" class="h-4 w-4 animate-spin" /><Play v-else class="h-4 w-4" /> Run all fields
            </button>
            <input ref="fileInput" type="file" accept=".kml,.kmz,.geojson,.json" multiple class="hidden" @change="onPick" />
          </header>
          <p v-if="drawing" class="border-b border-slate-100 bg-brand-50 px-4 py-2 text-sm text-brand-700">Click on the map to add corners. Double-click to finish.</p>
          <p v-if="fileError" class="border-b border-slate-100 bg-red-50 px-4 py-2 text-sm text-red-700">{{ fileError }}</p>

          <div v-if="!fields.length" class="m-4 flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center"
            :class="dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-slate-50'"
            @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="onDrop">
            <Upload class="h-6 w-6 text-slate-500" />
            <p class="text-[15px] text-slate-800">Drop a KML, KMZ or GeoJSON file here</p>
            <p class="text-sm text-slate-500">A file can hold one field or many. Or use Draw field.</p>
          </div>

          <div v-else class="overflow-x-auto" @dragover.prevent @drop.prevent="onDrop">
            <table class="w-full text-sm">
              <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                <tr><th class="px-4 py-3 text-left">Field</th><th class="px-4 py-3 text-right">Mapped (ha)</th><th class="px-4 py-3 text-left">Status</th><th class="px-4 py-3 text-left">Steps</th><th class="px-4 py-3 text-right">Options</th></tr>
              </thead>
              <tbody>
                <tr v-for="f in fields" :key="f.uid" class="border-t border-slate-100" :class="f.uid === selectedUid ? 'bg-brand-50/60' : ''">
                  <td class="px-4 py-3">
                    <p class="font-medium text-slate-900">{{ f.parcelId || f.name }}</p>
                    <p class="text-xs text-slate-500">{{ f.parcelId ? (f.decl?.farmer_name || f.name) : f.source }}</p>
                  </td>
                  <td class="px-4 py-3 text-right tabular-nums">{{ f.areaHa }}</td>
                  <td class="px-4 py-3">
                    <UiStatusPill v-if="f.status === 'draft'" tone="amber" label="Details needed" />
                    <UiStatusPill v-else-if="f.status === 'saving'" tone="slate" label="Saving" />
                    <UiStatusPill v-else-if="fieldResult(f)" :tone="RESULT[fieldResult(f)].tone" :label="RESULT[fieldResult(f)].label" />
                    <UiStatusPill v-else tone="blue" :label="f.done ? `Step ${f.done} of 4 done` : 'Saved, not run'" />
                  </td>
                  <td class="px-4 py-3">
                    <div class="flex gap-1">
                      <span v-for="(s, i) in STEP_DEFS" :key="s.key" class="grid h-6 w-6 place-items-center rounded-full border-2 text-[11px]"
                        :class="i < f.done ? STATUS[stepStatus(f, s.key)].circle : f.runningStep === i ? 'border-brand-500 bg-white' : 'border-slate-300 bg-white text-slate-400'">
                        <Loader2 v-if="f.runningStep === i" class="h-3 w-3 animate-spin text-brand-700" />
                        <template v-else-if="i < f.done"><Check v-if="stepStatus(f, s.key) === 'PASS'" class="h-3 w-3" /><AlertTriangle v-else-if="stepStatus(f, s.key) === 'REVIEW'" class="h-3 w-3" /><X v-else class="h-3 w-3" /></template>
                        <template v-else>{{ i + 1 }}</template>
                      </span>
                    </div>
                  </td>
                  <td class="px-4 py-3 text-right"><UiRowOptions :items="rowOptions(f)" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- selected field -->
        <template v-if="sel">
          <UiSectionCard v-if="sel.status !== 'saved'" :title="sel.name">
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <UiReadField label="Mapped area (ha)" :value="sel.areaHa" />
              <UiReadField label="Centre" :value="`${sel.lat.toFixed(5)}, ${sel.lon.toFixed(5)}`" />
              <UiReadField label="Source" :value="sel.source" />
            </div>
            <div class="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p class="text-sm text-slate-600">Drag the corners on the map to adjust. Save to enter the farmer's declaration.</p>
              <div class="flex gap-2">
                <button :class="BTN_OUTLINE" @click="removeField(sel)"><Trash2 class="h-4 w-4" /> Remove</button>
                <button :class="BTN_PRIMARY" @click="openSave(sel)"><Save class="h-4 w-4" /> Save field</button>
              </div>
            </div>
          </UiSectionCard>

          <template v-else>
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
              <div>
                <p class="text-[15px] font-medium text-brand-700">{{ sel.parcelId }} · {{ sel.name }}</p>
                <p class="text-sm text-slate-600">{{ sel.decl?.farmer_name || 'Farmer on record' }} · {{ sel.areaHa }} ha mapped<template v-if="sel.decl"> · {{ sel.decl.declared_area_ha }} ha declared</template></p>
              </div>
              <button v-if="sel.done < 4" :class="BTN_OUTLINE" :disabled="sel.running || busy" @click="runAllSteps(sel)"><Play class="h-4 w-4" /> Run remaining steps</button>
              <button v-else :class="BTN_PRIMARY" @click="router.push(`/verify-${sel.parcelId}`)"><Eye class="h-4 w-4" /> Open full verification</button>
            </div>

            <section v-for="(s, i) in STEP_DEFS" :key="s.key" class="rounded-lg border bg-white"
              :class="i < sel.done ? 'border-slate-200' : i === sel.done ? 'border-brand-300' : 'border-slate-200 opacity-60'">
              <header class="flex items-center gap-3 px-4 py-3" :class="i < sel.done ? 'border-b border-slate-200' : ''">
                <span class="grid h-8 w-8 flex-shrink-0 place-items-center rounded-full border-2 text-sm"
                  :class="i < sel.done ? STATUS[stepStatus(sel, s.key)].circle : 'border-slate-300 bg-white text-slate-500'">
                  <template v-if="i < sel.done"><Check v-if="stepStatus(sel, s.key) === 'PASS'" class="h-4 w-4" /><AlertTriangle v-else-if="stepStatus(sel, s.key) === 'REVIEW'" class="h-4 w-4" /><X v-else class="h-4 w-4" /></template>
                  <Lock v-else-if="i > sel.done" class="h-3.5 w-3.5" />
                  <template v-else>{{ i + 1 }}</template>
                </span>
                <div class="min-w-0 flex-1">
                  <p class="font-medium text-slate-900">Step {{ i + 1 }} · {{ s.title }}</p>
                  <p class="text-sm text-slate-600">{{ s.text }}</p>
                </div>
                <UiStatusPill v-if="i < sel.done" :tone="STATUS[stepStatus(sel, s.key)].tone" :label="STATUS[stepStatus(sel, s.key)].label" />
                <button v-else-if="i === sel.done" :class="BTN_PRIMARY" :disabled="sel.running || busy" @click="runStep(sel, i)">
                  <Loader2 v-if="sel.runningStep === i" class="h-4 w-4 animate-spin" /><Play v-else class="h-4 w-4" />
                  {{ sel.runningStep === i ? 'Running…' : `Run step ${i + 1}` }}
                </button>
              </header>

              <div v-if="i < sel.done && sel.v" class="space-y-4 p-4">
                <ul v-if="stepFlags(sel, s.key).length" class="space-y-1">
                  <li v-for="fl in stepFlags(sel, s.key)" :key="fl" class="rounded bg-amber-50 px-3 py-1.5 text-sm text-amber-800">{{ fl }}</li>
                </ul>

                <div v-if="s.key === 'verify'" class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <UiReadField label="Inside miller zone" :value="sel.location ? (sel.location.inZone ? 'Yes, Mumias' : 'No') : null" />
                  <UiReadField label="Nearest village" :value="sel.location ? `${sel.location.village}, ${sel.location.villageKm} km` : null" />
                  <UiReadField label="Distance to mill" :value="sel.location ? `${sel.location.millKm} km` : null" />
                  <UiReadField label="Overlap with registered fields" :value="sel.location ? (sel.location.overlaps.length ? sel.location.overlaps.join(', ') : 'None') : null" />
                  <UiReadField label="Cane detected"><span :class="sel.v.verify.cane_detected ? 'text-green-700' : 'text-red-700'">{{ sel.v.verify.cane_detected ? 'Yes' : 'No' }}</span></UiReadField>
                  <UiReadField label="NDRE (minimum for age)" :value="`${sel.v.verify.ndre_now.toFixed(2)} (${sel.v.verify.ndre_expected_min.toFixed(2)})`" />
                  <UiReadField label="Mapped area (ha)" :value="sel.v.verify.mapped_area_ha" />
                  <UiReadField label="Declared area (ha)" :value="sel.v.verify.declared_area_ha" />
                  <UiReadField label="Difference" :value="`${sel.v.verify.area_diff_pct > 0 ? '+' : ''}${sel.v.verify.area_diff_pct}%`" />
                  <UiReadField label="Planting or last cut (satellite)" :value="fmtDate(sel.v.verify.detected_start_date)" />
                  <UiReadField label="Declared by farmer" :value="fmtDate(sel.v.verify.declared_start_date)" />
                  <UiReadField label="Crop age" :value="`${sel.v.verify.crop_age_months} months`" />
                </div>

                <template v-else-if="s.key === 'track'">
                  <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <UiReadField label="Past harvests found" :value="`${sel.v.track?.summary?.cycles_observed ?? 0} over ${sel.v.track?.summary?.years_covered ?? 0} years`" />
                    <UiReadField label="Average yield (satellite)" :value="`${sel.v.track?.summary?.avg_sat_yield_t_ha ?? '–'} t/ha`" />
                    <UiReadField label="Delivered to the mill" :value="`${sel.v.track?.summary?.delivery_match_rate ?? 0}%`" />
                  </div>
                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-sm">
                      <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                        <tr><th class="px-3 py-2 text-left">Cycle</th><th class="px-3 py-2 text-left">Harvested</th><th class="px-3 py-2 text-right">Satellite t</th><th class="px-3 py-2 text-right">Delivered t</th></tr>
                      </thead>
                      <tbody>
                        <tr v-for="c in (sel.v.track?.cycles || []).slice().reverse()" :key="c.start_date" class="border-t border-slate-100">
                          <td class="px-3 py-2">{{ c.cycle_label }}</td><td class="px-3 py-2">{{ fmtDate(c.harvest_date) }}</td>
                          <td class="px-3 py-2 text-right tabular-nums">{{ c.sat_yield_tonnes }}</td><td class="px-3 py-2 text-right tabular-nums">{{ c.delivered_tonnes ?? '–' }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </template>

                <template v-else-if="s.key === 'size'">
                  <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <UiReadField label="Forecast yield" :value="`${sel.v.size.forecast_yield_t_ha} t/ha`" />
                    <UiReadField label="Forecast cane" :value="`${sel.v.size.forecast_tonnes} t`" />
                    <UiReadField label="Expected cane value" :value="kes(sel.v.size.expected_value_kes)" />
                    <UiReadField label="MiwaScore" :value="sel.v.size.miwascore.toFixed(1)" />
                    <UiReadField label="Advance rate" :value="`${Math.round(sel.v.size.advance_rate * 100)}%`" />
                    <UiReadField label="Loan limit"><span class="font-medium text-brand-700">{{ kes(sel.v.size.loan_limit_kes) }}</span></UiReadField>
                  </div>
                  <p class="text-sm text-slate-600">After disbursement the bank is alerted on a crop health drop, drought stress, fire or sudden loss, and neglect.</p>
                </template>

                <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <UiReadField label="Harvest window" :value="`${fmtDate(sel.v.recover.harvest_window_start)} – ${fmtDate(sel.v.recover.harvest_window_end)}`" />
                  <UiReadField label="Crop maturity" :value="`${sel.v.recover.maturity_pct}%`" />
                  <UiReadField label="Mill" :value="sel.v.recover.mill" />
                  <UiReadField label="Outgrower account" :value="sel.v.recover.outgrower_account" />
                  <UiReadField label="Side-selling history" :value="sel.v.recover.side_selling_flags ? `${sel.v.recover.side_selling_flags} flag(s)` : 'None'" />
                </div>
              </div>
            </section>

            <div v-if="fieldResult(sel)" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
              :class="{ VERIFIED: 'border-green-300 bg-green-50', VERIFIED_WITH_FLAGS: 'border-amber-300 bg-amber-50', NOT_VERIFIED: 'border-red-300 bg-red-50' }[fieldResult(sel)]">
              <div class="flex items-center gap-3"><UiStatusPill :tone="RESULT[fieldResult(sel)].tone" :label="RESULT[fieldResult(sel)].label" /><span class="text-sm text-slate-800">All four steps run for {{ sel.parcelId }}</span></div>
              <button :class="BTN_PRIMARY" @click="router.push(`/verify-${sel.parcelId}`)">Open full verification</button>
            </div>
          </template>
        </template>
      </div>

      <!-- map -->
      <div class="xl:sticky xl:top-[76px] xl:h-[calc(100vh-215px)]">
        <div class="relative h-full min-h-[460px] overflow-hidden rounded-lg border border-slate-200 bg-[#e8eedf]"
          @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="onDrop">
          <div ref="el" class="absolute inset-0" />
          <BasemapPicker v-model="bm" @update:model-value="changeBm" />
          <div v-if="!fields.length && !drawing" class="pointer-events-none absolute inset-x-0 bottom-4 mx-auto w-fit rounded-md bg-white/95 px-3 py-2 text-sm text-slate-700 shadow-sm">Drop a file on the map, or use Draw field</div>
          <div v-if="dragging" class="pointer-events-none absolute inset-0 grid place-items-center bg-brand-700/20 text-lg font-medium text-white">Drop to load the fields</div>
          <div v-if="fields.length" class="absolute bottom-2 left-2 space-y-0.5 rounded-md bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-sm">
            <p class="flex items-center gap-2"><span class="w-5 border-t-2 border-dashed border-orange-600" />Not saved</p>
            <p class="flex items-center gap-2"><span class="w-5 border-t-2 border-blue-600" />Saved</p>
            <p class="flex items-center gap-2"><span class="w-5 border-t-2 border-green-600" />Verified</p>
            <p class="flex items-center gap-2"><span class="w-5 border-t-2 border-amber-600" />Verified with flags</p>
            <p class="flex items-center gap-2"><span class="w-5 border-t-2 border-red-600" />Not verified</p>
          </div>
        </div>
      </div>
    </div>

    <!-- save dialog -->
    <div v-if="dialog" class="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" @click.self="dialog = null">
      <div class="w-full max-w-2xl rounded-lg bg-white shadow-xl">
        <header class="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 class="text-lg font-medium text-brand-700">Save field</h2>
            <p class="text-sm text-slate-600">{{ dialog.field.name }} · {{ dialog.field.areaHa }} ha mapped<template v-if="dialog.queue.length"> · {{ dialog.queue.length }} more after this</template></p>
          </div>
          <button class="rounded p-1 text-slate-500 hover:bg-slate-100" title="Close" @click="dialog = null"><X class="h-5 w-5" /></button>
        </header>
        <div class="max-h-[65vh] overflow-y-auto px-5 py-4">
          <div class="mb-3 flex items-center justify-between">
            <p class="text-sm font-medium text-slate-800">What the farmer declares</p>
            <button class="text-sm text-brand-700 hover:underline" @click="sampleValues">Sample values</button>
          </div>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Farmer name <span class="text-red-600">*</span></span><input v-model="form.farmer_name" :class="INPUT" /></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Phone number</span><input v-model="form.phone" :class="INPUT" /></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Village <span class="text-red-600">*</span></span><input v-model="form.village" :class="INPUT" /></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Sub-county</span><select v-model="form.sub_county" :class="INPUT"><option v-for="s in SUB_COUNTIES" :key="s">{{ s }}</option></select></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Plot name</span><input v-model="form.plot_name" :class="INPUT" /></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Declared area (ha) <span class="text-red-600">*</span></span><input v-model="form.declared_area_ha" type="number" step="0.01" min="0" :class="INPUT" /></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Crop cycle <span class="text-red-600">*</span></span><select v-model.number="form.crop_cycle" :class="INPUT"><option v-for="c in CYCLES" :key="c.v" :value="c.v">{{ c.l }}</option></select></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">{{ Number(form.crop_cycle) === 0 ? 'Planting date' : 'Last cut date' }} <span class="text-red-600">*</span></span><input v-model="form.start_date" type="date" :class="INPUT" /></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Variety</span><select v-model="form.variety" :class="INPUT"><option v-for="v in VARIETIES" :key="v">{{ v }}</option></select></label>
            <label class="block"><span class="mb-1 block text-sm text-slate-600">Outgrower account no.</span><input v-model="form.outgrower_account" :class="INPUT" /></label>
          </div>
          <p v-if="formError" class="mt-3 text-sm text-red-700">{{ formError }}</p>
        </div>
        <footer class="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button :class="BTN_OUTLINE" @click="dialog = null">Cancel</button>
          <button v-if="dialog.queue.length" :class="BTN_OUTLINE" :disabled="dialog.field.status === 'saving'" @click="submitSave(false)">Save</button>
          <button :class="BTN_PRIMARY" :disabled="dialog.field.status === 'saving'" @click="submitSave(true)">
            <Loader2 v-if="dialog.field.status === 'saving'" class="h-4 w-4 animate-spin" /><Save v-else class="h-4 w-4" />
            {{ dialog.queue.length ? 'Save and next' : 'Save' }}
          </button>
        </footer>
      </div>
    </div>
  </div>
</template>
