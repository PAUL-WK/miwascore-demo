<script setup>
// Add features to an existing layer: upload a file or draw polygons on the map.
// They are appended to the layer's table as new rows.
import { ref, computed, watch, onBeforeUnmount, nextTick, markRaw } from 'vue'
import { UploadCloud, FileText, Loader2, X, PenLine, Trash2, PlayCircle, CheckCircle } from 'lucide-vue-next'
import { Map as OlMap, View } from 'ol'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import GeoJSON from 'ol/format/GeoJSON'
import Draw from 'ol/interaction/Draw'
import Modify from 'ol/interaction/Modify'
import { Style, Fill, Stroke, Text } from 'ol/style'
import { getArea } from 'ol/sphere'
import 'ol/ol.css'
import UiModal from '@/components/ui/UiModal.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import BasemapPicker from '@/components/map/BasemapPicker.vue'
import { createBasemapLayers, setBasemap } from '@/components/map/basemaps.js'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { readFieldFile, safeColumnName, toColumnValue, ACCEPTED_FIELD_FILES } from '@/utils/fieldFiles.js'
import { satelliteService } from '@/services/satelliteService.js'

const props = defineProps({ layer: { type: Object, required: true } })
const emit = defineEmits(['close', 'added', 'run'])

const OPTS = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
const fmt = new GeoJSON()
const tableCols = computed(() => props.layer.columns || [])
const mode = ref('upload')
const tabs = [{ label: 'Upload file', value: 'upload' }, { label: 'Draw on map', value: 'draw' }]
const saving = ref(false), progress = ref(0), err = ref('')
const added = ref(null)          // gids of the rows just added

// ── upload ──────────────────────────────────────────────────────────────────
const file = ref(null), fileFeatures = ref([]), reading = ref(false), dragging = ref(false)
const mapping = ref({})          // table column -> file column ('' = leave empty)
const plotFrom = ref('')         // file column with PlotNo ('' = generate)
const fileCols = computed(() => {
  const s = new Set()
  fileFeatures.value.slice(0, 500).forEach(f => Object.keys(f.properties || {}).forEach(k => s.add(k)))
  return [...s]
})
async function pick(f) {
  if (!f) return
  err.value = ''; reading.value = true; file.value = f; fileFeatures.value = []
  try {
    const feats = await readFieldFile(f)
    if (!feats.length) throw new Error('no polygons found')
    fileFeatures.value = feats
    // match file columns to table columns by name
    const m = {}
    for (const c of tableCols.value) {
      const hit = fileCols.value.find(fc => fc === c.name) ||
        fileCols.value.find(fc => fc.toLowerCase() === c.column) ||
        fileCols.value.find(fc => safeColumnName(fc) === c.column)
      m[c.column] = hit || ''
    }
    mapping.value = m
    plotFrom.value = fileCols.value.find(fc => fc === props.layer.plot_no_column) ||
      fileCols.value.find(fc => /^plot[_ ]?(no|num|number|code|id)$/i.test(fc)) || ''
  } catch (e) {
    err.value = `Could not read ${f.name}: ${e.message}`
    file.value = null
  } finally { reading.value = false }
}
const unmatched = computed(() => fileCols.value.filter(fc => fc !== plotFrom.value && !Object.values(mapping.value).includes(fc)))
const plotOf = v => (v == null ? null : String(v).trim().toUpperCase() || null)

// ── draw ────────────────────────────────────────────────────────────────────
const mapEl = ref(null), bm = ref('satellite'), drawing = ref(false), loadingMap = ref(false)
const drawn = ref([])            // [{ uid, feature, area_ha, values: { column: value } }]
let map = null, draw = null, bmLayers = null, uid = 0
const existingSource = new VectorSource()
const drawnSource = new VectorSource()

const existingStyle = f => new Style({
  stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 1.2 }),
  fill: new Fill({ color: 'rgba(255,255,255,0.08)' }),
  text: map && map.getView().getZoom() >= 15 ? new Text({ text: String(f.get('field_code') ?? ''), font: '11px Arial', fill: new Fill({ color: '#fff' }), stroke: new Stroke({ color: '#000', width: 2 }) }) : undefined,
})
const drawnStyle = f => new Style({
  stroke: new Stroke({ color: '#f59e0b', width: 2.5 }),
  fill: new Fill({ color: 'rgba(245,158,11,0.2)' }),
  text: new Text({ text: `New ${f.get('n')}`, font: 'bold 12px Arial', fill: new Fill({ color: '#fff' }), stroke: new Stroke({ color: '#92400e', width: 3 }) }),
})

function emptyValues() { return Object.fromEntries(tableCols.value.map(c => [c.column, c.type === 'boolean' ? null : ''])) }
function areaOf(f) { return Math.round(getArea(f.getGeometry()) / 100) / 100 }

async function initMap() {
  if (map || !mapEl.value) return
  bmLayers = createBasemapLayers(bm.value)
  map = markRaw(new OlMap({
    target: mapEl.value,
    layers: [...Object.values(bmLayers),
      new VectorLayer({ source: existingSource, style: existingStyle, zIndex: 2 }),
      new VectorLayer({ source: drawnSource, style: drawnStyle, zIndex: 5 })],
    view: new View({ center: [3870000, 38000], zoom: 12 }),
    controls: [],
  }))
  const modify = new Modify({ source: drawnSource })
  modify.on('modifyend', () => drawn.value.forEach(d => { d.area_ha = areaOf(d.feature) }))
  map.addInteraction(modify)
  const b = props.layer.bbox
  if (b?.length === 4) map.getView().fit(fmt.readGeometry({ type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] }, OPTS).getExtent(), { padding: [30, 30, 30, 30], maxZoom: 17 })
  loadingMap.value = true
  try {
    const rows = await satelliteService.layerGeometries(props.layer.id)
    existingSource.addFeatures(rows.map(r => { const f = fmt.readFeature({ type: 'Feature', geometry: r.geometry, properties: { field_code: r.field_code } }, OPTS); return f }))
  } catch (e) { err.value = `Could not load the layer's fields: ${e.message}` }
  finally { loadingMap.value = false }
}
watch(mode, async m => { if (m === 'draw') { await nextTick(); initMap(); setTimeout(() => map?.updateSize(), 50) } })
watch(bm, k => bmLayers && setBasemap(bmLayers, k))

function startDraw() {
  stopDraw()
  draw = new Draw({ source: drawnSource, type: 'Polygon' })
  draw.on('drawend', e => {
    const n = ++uid
    e.feature.set('n', n)
    drawn.value.push({ uid: n, feature: markRaw(e.feature), area_ha: areaOf(e.feature), plot_no: '', values: emptyValues() })
    stopDraw()
  })
  map.addInteraction(draw)
  drawing.value = true
}
function stopDraw() { if (draw) map.removeInteraction(draw); draw = null; drawing.value = false }
function removeDrawn(d) { drawnSource.removeFeature(d.feature); drawn.value = drawn.value.filter(x => x.uid !== d.uid) }
onBeforeUnmount(() => { stopDraw(); map?.setTarget(null) })

// ── save ────────────────────────────────────────────────────────────────────
const count = computed(() => (mode.value === 'upload' ? fileFeatures.value.length : drawn.value.length))
async function save() {
  err.value = ''
  let features
  if (mode.value === 'upload') {
    features = fileFeatures.value.map(f => ({
      properties: {
        ...Object.fromEntries(tableCols.value.filter(c => mapping.value[c.column])
          .map(c => [c.column, toColumnValue(f.properties?.[mapping.value[c.column]], c.type)])),
        plot_no: plotFrom.value ? plotOf(f.properties?.[plotFrom.value]) : null,
      },
      geometry: f.geometry,
    }))
  } else {
    if (drawing.value) stopDraw()
    features = drawn.value.map(d => ({
      properties: { ...Object.fromEntries(tableCols.value.map(c => [c.column, toColumnValue(d.values[c.column], c.type)])), plot_no: plotOf(d.plot_no) },
      geometry: fmt.writeGeometryObject(d.feature.getGeometry(), { ...OPTS, decimals: 7 }),
    }))
  }
  if (!features.length) return (err.value = mode.value === 'upload' ? 'Choose a file first.' : 'Draw at least one polygon.')
  const given = features.map(f => f.properties.plot_no).filter(Boolean)
  const dupes = [...new Set(given.filter((v, i) => given.indexOf(v) !== i))]
  if (dupes.length) return (err.value = `PlotNo must be unique. Repeated: ${dupes.slice(0, 5).join(', ')}`)
  saving.value = true; progress.value = 0
  try {
    added.value = await satelliteService.addFeatures(props.layer.id, features, p => { progress.value = Math.round(p * 100) })
    emit('added', added.value)
  } catch (e) {
    err.value = `Saving failed: ${e.message}`
  } finally { saving.value = false }
}
const cellIn = 'w-full min-w-[7rem] rounded border border-slate-300 bg-white px-2 py-1 text-sm focus:border-brand-600 focus:outline-none'
const inputType = t => (t === 'date' ? 'date' : t === 'numeric' || t === 'integer' ? 'number' : 'text')
</script>

<template>
  <UiModal :title="`Add features to ${layer.name}`" width="max-w-5xl" @close="emit('close')">
    <!-- done -->
    <div v-if="added" class="space-y-4 text-sm">
      <div class="flex items-start gap-3 rounded-md bg-green-50 px-4 py-3 text-green-800">
        <CheckCircle class="mt-0.5 h-5 w-5" />
        <div>
          <p class="font-medium">{{ added.length }} feature{{ added.length === 1 ? '' : 's' }} added to {{ layer.table_name }}</p>
          <p class="mt-0.5">New gid{{ added.length === 1 ? '' : 's' }}: {{ added.length > 12 ? `${added[0]} to ${added[added.length - 1]}` : added.join(', ') }}</p>
        </div>
      </div>
      <p class="text-slate-600">Earlier runs don't include them. Run the indices for just these features, or include them in the next run of the whole layer.</p>
    </div>

    <div v-else class="space-y-4 text-sm">
      <UiTabs v-model="mode" :tabs="tabs" />

      <!-- upload -->
      <template v-if="mode === 'upload'">
        <div
          v-if="!file" class="rounded-lg border-2 border-dashed p-8 text-center"
          :class="dragging ? 'border-brand-600 bg-brand-50' : 'border-slate-300'"
          @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="dragging = false; pick($event.dataTransfer.files?.[0])"
        >
          <UploadCloud class="mx-auto mb-2 h-8 w-8 text-slate-400" />
          <p class="font-medium text-slate-700">Drop a file here or choose one</p>
          <p class="mb-3 mt-1 text-xs text-slate-500">GeoPackage, shapefile (.zip), GeoJSON, KML / KMZ, or CSV with a WKT column</p>
          <label :class="BTN_OUTLINE" class="cursor-pointer">Choose file
            <input type="file" class="hidden" :accept="ACCEPTED_FIELD_FILES" @change="pick($event.target.files?.[0])" />
          </label>
        </div>
        <template v-else>
          <div class="flex items-center gap-3 rounded-md border border-slate-200 bg-slate-50 p-3">
            <FileText class="h-7 w-7 text-brand-700" />
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium text-slate-800">{{ file.name }}</p>
              <p class="text-xs text-slate-500">{{ reading ? 'Reading…' : `${fileFeatures.length} polygons, ${fileCols.length} columns` }}</p>
            </div>
            <button class="rounded p-1 text-slate-500 hover:bg-slate-200" title="Remove file" :disabled="saving" @click="file = null; fileFeatures = []"><X class="h-4 w-4" /></button>
          </div>
          <div v-if="fileFeatures.length">
            <p class="mb-1.5 text-slate-600">Match the file's columns to the table's columns</p>
            <div class="max-h-72 overflow-auto rounded-md border border-slate-200">
              <table class="w-full text-sm">
                <thead class="sticky top-0 bg-slate-100 text-xs uppercase text-slate-700">
                  <tr><th class="px-3 py-2 text-left">Table column</th><th class="px-3 py-2 text-left">Type</th><th class="px-3 py-2 text-left">From file column</th><th class="px-3 py-2 text-left">First value</th></tr>
                </thead>
                <tbody>
                  <tr class="border-t border-slate-100 bg-slate-50">
                    <td class="px-3 py-1.5 font-mono">plot_no</td>
                    <td class="px-3 py-1.5 text-slate-600">PlotNo</td>
                    <td class="px-3 py-1.5">
                      <select v-model="plotFrom" :class="cellIn">
                        <option value="">Generate (PLT-000001, …)</option><option v-for="fc in fileCols" :key="fc" :value="fc">{{ fc }}</option>
                      </select>
                    </td>
                    <td class="max-w-[12rem] truncate px-3 py-1.5 text-slate-600">{{ plotFrom ? (plotOf(fileFeatures[0].properties?.[plotFrom]) ?? 'generated') : 'generated' }}</td>
                  </tr>
                  <tr v-for="c in tableCols" :key="c.column" class="border-t border-slate-100">
                    <td class="px-3 py-1.5 font-mono">{{ c.column }}</td>
                    <td class="px-3 py-1.5 text-slate-600">{{ c.type }}</td>
                    <td class="px-3 py-1.5">
                      <select v-model="mapping[c.column]" :class="cellIn">
                        <option value="">Leave empty</option><option v-for="fc in fileCols" :key="fc" :value="fc">{{ fc }}</option>
                      </select>
                    </td>
                    <td class="max-w-[12rem] truncate px-3 py-1.5 text-slate-600">{{ mapping[c.column] ? (toColumnValue(fileFeatures[0].properties?.[mapping[c.column]], c.type) ?? '—') : '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="unmatched.length" class="mt-1.5 text-xs text-slate-500">Not stored (no matching table column): {{ unmatched.join(', ') }}</p>
          </div>
        </template>
      </template>

      <!-- draw -->
      <template v-else>
        <div class="flex flex-wrap items-center gap-2">
          <button :class="drawing ? BTN_PRIMARY : BTN_OUTLINE" @click="drawing ? stopDraw() : startDraw()"><PenLine class="h-4 w-4" /> {{ drawing ? 'Cancel drawing' : 'Draw polygon' }}</button>
          <span class="text-slate-500">
            <template v-if="drawing">Click to add corners, double-click to finish.</template>
            <template v-else-if="loadingMap">Loading the layer's fields…</template>
            <template v-else>White outlines are the layer's fields. Drag a corner of a new polygon to adjust it.</template>
          </span>
        </div>
        <div class="relative h-[380px] overflow-hidden rounded-md border border-slate-200">
          <div ref="mapEl" class="h-full w-full" />
          <BasemapPicker v-model="bm" />
        </div>
        <div v-if="drawn.length" class="max-h-56 overflow-auto rounded-md border border-slate-200">
          <table class="w-full text-sm">
            <thead class="sticky top-0 bg-slate-100 text-xs uppercase text-slate-700">
              <tr>
                <th class="px-3 py-2 text-left">New</th><th class="px-3 py-2 text-right">Area (ha)</th><th class="px-3 py-2 text-left">PlotNo</th>
                <th v-for="c in tableCols" :key="c.column" class="px-3 py-2 text-left font-mono normal-case">{{ c.column }}</th><th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="d in drawn" :key="d.uid" class="border-t border-slate-100">
                <td class="px-3 py-1.5 font-medium">New {{ d.uid }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ d.area_ha }}</td>
                <td class="px-2 py-1.5"><input v-model="d.plot_no" placeholder="Generated" :class="cellIn" /></td>
                <td v-for="c in tableCols" :key="c.column" class="px-2 py-1.5">
                  <select v-if="c.type === 'boolean'" v-model="d.values[c.column]" :class="cellIn">
                    <option :value="null">—</option><option :value="true">yes</option><option :value="false">no</option>
                  </select>
                  <input v-else v-model="d.values[c.column]" :type="inputType(c.type)" :class="cellIn" />
                </td>
                <td class="px-2 py-1.5"><button class="rounded p-1 text-slate-500 hover:bg-slate-100" title="Remove" @click="removeDrawn(d)"><Trash2 class="h-4 w-4" /></button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-red-700">{{ err }}</p>
    </div>

    <template #footer>
      <template v-if="added">
        <button :class="BTN_OUTLINE" @click="emit('close')">Close</button>
        <button :class="BTN_PRIMARY" @click="emit('run', added)"><PlayCircle class="h-4 w-4" /> Run indices for these {{ added.length }}</button>
      </template>
      <template v-else>
        <button :class="BTN_OUTLINE" :disabled="saving" @click="emit('close')">Cancel</button>
        <button :class="BTN_PRIMARY" :disabled="!count || saving" @click="save">
          <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />{{ saving ? `Saving ${progress}%` : `Add ${count || ''} to ${layer.table_name}` }}
        </button>
      </template>
    </template>
  </UiModal>
</template>
