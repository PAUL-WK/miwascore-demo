<script setup>
// Upload a layer: creates its own table (lyr_<name>) with the file's columns, then loads the features.
import { ref, computed } from 'vue'
import { UploadCloud, FileText, Loader2, X } from 'lucide-vue-next'
import UiModal from '@/components/ui/UiModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { readFieldFile, guessColumn, buildColumns, toColumnValue, ACCEPTED_FIELD_FILES } from '@/utils/fieldFiles.js'
import { satelliteService } from '@/services/satelliteService.js'

const emit = defineEmits(['close', 'saved'])

const file = ref(null), features = ref([]), reading = ref(false), err = ref('')
const name = ref(''), columns = ref([])
const idCol = ref(''), dateCol = ref(''), cycleCol = ref('')
const plotCol = ref('')   // file column holding PlotNo (stored as plot_no, not as its own column)
const saving = ref(false), progress = ref(0), dragging = ref(false)
const gpkgLayers = ref([]), gpkgLayer = ref('')   // GeoPackage with several feature layers

const tableName = computed(() => {
  const s = name.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50)
  return `lyr_${s || 'layer'}`
})
const included = computed(() => columns.value.filter(c => c.include && c.name !== plotCol.value))
const plotValue = f => { const v = plotCol.value ? f.properties?.[plotCol.value] : null; return v == null ? '' : String(v).trim().toUpperCase() }
const plotStats = computed(() => {
  if (!plotCol.value) return { given: 0, blank: features.value.length, dupes: [] }
  const seen = new Map()
  for (const f of features.value) { const v = plotValue(f); if (v) seen.set(v, (seen.get(v) || 0) + 1) }
  const given = [...seen.values()].reduce((a, b) => a + b, 0)
  return { given, blank: features.value.length - given, dupes: [...seen].filter(([, n]) => n > 1).map(([k]) => k) }
})
const totalArea = computed(() => features.value.reduce((a, f) => a + (f.area_ha || 0), 0))
const geometryType = computed(() => [...new Set(features.value.map(f => f.geometry.type))].join(', '))
const dateProblems = computed(() => {
  const c = columns.value.find(x => x.column === dateCol.value)
  if (!c) return 0
  return features.value.filter(f => { const v = f.properties[c.name]; return v != null && v !== '' && toColumnValue(v, 'date') == null }).length
})

async function pick(f, layer = null) {
  if (!f) return
  err.value = ''; reading.value = true; file.value = f; features.value = []; columns.value = []
  if (!layer) { gpkgLayers.value = []; gpkgLayer.value = '' }
  try {
    const feats = await readFieldFile(f, { layer })
    gpkgLayers.value = feats.layers || []
    gpkgLayer.value = feats.layer || ''
    if (!feats.length) throw new Error(gpkgLayers.value.length > 1 ? 'no polygons in this layer; choose another layer' : 'no field boundaries (polygons) found')
    features.value = feats
    columns.value = buildColumns(feats)
    name.value = (layer ? '' : name.value) || (gpkgLayers.value.length > 1 ? gpkgLayer.value : f.name.replace(/\.\w+$/, ''))
    const names = columns.value.map(c => c.name)
    const byName = n => columns.value.find(c => c.name === n)?.column || ''
    idCol.value = byName(guessColumn(names, 'id'))
    dateCol.value = byName(guessColumn(names, 'date'))
    cycleCol.value = byName(guessColumn(names, 'cycle'))
    plotCol.value = names.find(n => /^plot[_ ]?(no|num|number|code|id)$/i.test(n)) || ''
    const d = columns.value.find(c => c.column === dateCol.value)
    if (d) d.type = 'date'
  } catch (e) {
    err.value = `Could not read ${f.name}: ${e.message}`
    if (!gpkgLayers.value.length) file.value = null
  } finally { reading.value = false }
}
function clear() { plotCol.value = ''; file.value = null; features.value = []; columns.value = []; err.value = ''; gpkgLayers.value = []; gpkgLayer.value = '' }
function onGpkgLayer(t) { name.value = ''; pick(file.value, t) }
function onDateCol(v) {
  dateCol.value = v
  const c = columns.value.find(x => x.column === v)
  if (c) { c.type = 'date'; c.include = true }
}
function keep(v) {
  const c = columns.value.find(x => x.column === v)
  if (c) c.include = true
}
function onIdCol(v) { idCol.value = v; keep(v) }
function onCycleCol(v) { cycleCol.value = v; keep(v) }

async function save() {
  err.value = ''
  if (!name.value.trim()) return (err.value = 'Give the layer a name.')
  const cols = included.value
  for (const c of cols) {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(c.column)) return (err.value = `Column name "${c.column}" can only use lower-case letters, digits and _.`)
  }
  if (new Set(cols.map(c => c.column)).size !== cols.length) return (err.value = 'Two columns have the same table name.')
  const mapped = [idCol.value, dateCol.value, cycleCol.value].filter(Boolean)
  if (mapped.some(m => !cols.find(c => c.column === m))) return (err.value = 'The ID, date and cycle columns must be included.')
  if (plotStats.value.dupes.length) return (err.value = `PlotNo must be unique. Repeated: ${plotStats.value.dupes.slice(0, 5).join(', ')}${plotStats.value.dupes.length > 5 ? ' …' : ''}`)

  saving.value = true; progress.value = 0
  const rows = features.value.map(f => ({
    properties: { ...Object.fromEntries(cols.map(c => [c.column, toColumnValue(f.properties?.[c.name], c.type)])), plot_no: plotValue(f) || null },
    geometry: f.geometry,
  }))
  try {
    const layer = await satelliteService.createLayer(
      { name: name.value.trim(), sourceFile: file.value?.name, geometryType: geometryType.value,
        fieldIdColumn: idCol.value, plantDateColumn: dateCol.value, cropCycleColumn: cycleCol.value,
        plotNoColumn: plotCol.value },
      cols.map(({ name: n, column, type }) => ({ name: n, column, type })),
      rows, p => { progress.value = Math.round(p * 100) })
    emit('saved', layer)
  } catch (e) {
    err.value = `Saving failed: ${e.message}`
  } finally { saving.value = false }
}
const inCls = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600'
const cellIn = 'w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm focus:border-brand-600 focus:outline-none'
</script>

<template>
  <UiModal title="Upload layer" width="max-w-3xl" @close="emit('close')">
    <div class="space-y-4 text-sm">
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

      <div v-else class="flex items-center gap-3 rounded-md border border-slate-200 bg-slate-50 p-3">
        <FileText class="h-7 w-7 text-brand-700" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium text-slate-800">{{ file.name }}</p>
          <p class="text-xs text-slate-500">
            <template v-if="reading">Reading…</template>
            <template v-else>{{ features.length }} features ({{ geometryType }}), {{ totalArea.toFixed(1) }} ha, {{ columns.length }} columns</template>
          </p>
        </div>
        <button class="rounded p-1 text-slate-500 hover:bg-slate-200" title="Remove file" :disabled="saving" @click="clear"><X class="h-4 w-4" /></button>
      </div>

      <label v-if="gpkgLayers.length > 1" class="block text-slate-600">Layer in the GeoPackage
        <select :value="gpkgLayer" :class="inCls" class="mt-1" :disabled="reading || saving" @change="onGpkgLayer($event.target.value)">
          <option v-for="l in gpkgLayers" :key="l.table" :value="l.table">{{ l.label }} ({{ l.count }} {{ (l.geometryType || 'features').toLowerCase() }})</option>
        </select>
      </label>

      <template v-if="features.length">
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block text-slate-600">Layer name
            <input v-model="name" :class="inCls" class="mt-1" maxlength="120" />
          </label>
          <div class="text-slate-600">Table
            <p class="mt-1 rounded-md bg-slate-100 px-3 py-2 font-mono text-slate-800">{{ tableName }}</p>
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block text-slate-600">PlotNo column
            <select v-model="plotCol" :class="inCls" class="mt-1">
              <option value="">None: generate PLT-000001, …</option><option v-for="c in columns" :key="c.name" :value="c.name">{{ c.name }}</option>
            </select>
          </label>
          <label class="block text-slate-600">Field ID column
            <select :value="idCol" :class="inCls" class="mt-1" @change="onIdCol($event.target.value)">
              <option value="">Use the row number</option><option v-for="c in columns.filter(x => x.name !== plotCol)" :key="c.column" :value="c.column">{{ c.name }}</option>
            </select>
          </label>
          <label class="block text-slate-600">Plant / ratoon date column
            <select :value="dateCol" :class="inCls" class="mt-1" @change="onDateCol($event.target.value)">
              <option value="">None</option><option v-for="c in columns.filter(x => x.name !== plotCol)" :key="c.column" :value="c.column">{{ c.name }}</option>
            </select>
          </label>
          <label class="block text-slate-600">Crop cycle column
            <select :value="cycleCol" :class="inCls" class="mt-1" @change="onCycleCol($event.target.value)">
              <option value="">None</option><option v-for="c in columns.filter(x => x.name !== plotCol)" :key="c.column" :value="c.column">{{ c.name }}</option>
            </select>
          </label>
        </div>
        <p class="text-xs text-slate-500">
          <template v-if="plotCol">{{ plotStats.given }} features have a PlotNo<template v-if="plotStats.blank">, {{ plotStats.blank }} blank ones get a generated PLT-number</template>.</template>
          <template v-else>Every feature gets a generated PlotNo (PLT-000001, …). Farmers are attached to parcels by PlotNo.</template>
        </p>
        <p v-if="plotStats.dupes.length" class="rounded-md bg-red-50 px-3 py-2 text-red-700">PlotNo repeated in the file: {{ plotStats.dupes.slice(0, 8).join(', ') }}<template v-if="plotStats.dupes.length > 8"> …</template></p>
        <p v-if="dateProblems" class="rounded-md bg-amber-50 px-3 py-2 text-amber-800">{{ dateProblems }} features have a date that could not be read. They will be saved without a date.</p>

        <div>
          <p class="mb-1.5 text-slate-600">Columns in the table</p>
          <div class="max-h-72 overflow-auto rounded-md border border-slate-200">
            <table class="w-full text-sm">
              <thead class="sticky top-0 bg-slate-100 text-xs uppercase text-slate-700">
                <tr><th class="w-10 px-3 py-2 text-left">Keep</th><th class="px-3 py-2 text-left">In the file</th><th class="px-3 py-2 text-left">Table column</th><th class="px-3 py-2 text-left">Type</th><th class="px-3 py-2 text-left">First value</th></tr>
              </thead>
              <tbody>
                <tr v-for="c in columns" v-show="c.name !== plotCol" :key="c.name" class="border-t border-slate-100" :class="c.include ? '' : 'text-slate-400'">
                  <td class="px-3 py-1.5"><input v-model="c.include" type="checkbox" :disabled="[idCol, dateCol, cycleCol].includes(c.column)" /></td>
                  <td class="px-3 py-1.5">{{ c.name }}</td>
                  <td class="px-3 py-1.5"><input v-model="c.column" :class="cellIn" class="font-mono" :disabled="!c.include || [idCol, dateCol, cycleCol].includes(c.column)" /></td>
                  <td class="px-3 py-1.5">
                    <select v-model="c.type" :class="cellIn" :disabled="!c.include || c.column === dateCol">
                      <option value="text">text</option><option value="numeric">number</option><option value="integer">whole number</option>
                      <option value="date">date</option><option value="boolean">yes / no</option>
                    </select>
                  </td>
                  <td class="max-w-[10rem] truncate px-3 py-1.5 text-slate-600">{{ toColumnValue(features[0].properties?.[c.name], c.type) ?? '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-1.5 text-xs text-slate-500">
            The table also gets gid, plot_no, geom (EPSG:4326) and area_ha. Untick columns you don't want stored, such as farmer names, phone numbers or ID numbers.
          </p>
        </div>
      </template>

      <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-red-700">{{ err }}</p>
    </div>

    <template #footer>
      <button :class="BTN_OUTLINE" :disabled="saving" @click="emit('close')">Cancel</button>
      <button :class="BTN_PRIMARY" :disabled="!features.length || saving" @click="save">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />{{ saving ? `Saving ${progress}%` : `Create table with ${features.length || ''} features` }}
      </button>
    </template>
  </UiModal>
</template>
