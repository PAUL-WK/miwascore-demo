<script setup>
// Upload field boundaries as a named field set, mapping the ID, plant date and cycle columns.
import { ref, computed } from 'vue'
import { UploadCloud, FileText, Loader2, X } from 'lucide-vue-next'
import UiModal from '@/components/ui/UiModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { readFieldFile, guessColumn, toIsoDate, ACCEPTED_FIELD_FILES } from '@/utils/fieldFiles.js'
import { satelliteService } from '@/services/satelliteService.js'

const emit = defineEmits(['close', 'saved'])

const file = ref(null), features = ref([]), reading = ref(false), err = ref('')
const name = ref(''), idCol = ref(''), dateCol = ref(''), cycleCol = ref(''), keepOther = ref(false)
const saving = ref(false), progress = ref(0), dragging = ref(false)

const columns = computed(() => {
  const s = new Set()
  features.value.slice(0, 200).forEach(f => Object.keys(f.properties || {}).forEach(k => s.add(k)))
  return [...s]
})
const preview = computed(() => features.value.slice(0, 5).map((f, i) => ({
  code: idCol.value ? String(f.properties[idCol.value] ?? '') : `F${String(i + 1).padStart(4, '0')}`,
  date: dateCol.value ? toIsoDate(f.properties[dateCol.value]) : null,
  cycle: cycleCol.value ? f.properties[cycleCol.value] : null,
  area: f.area_ha,
})))
const totalArea = computed(() => features.value.reduce((a, f) => a + (f.area_ha || 0), 0))
const badDates = computed(() => !dateCol.value ? 0 :
  features.value.filter(f => f.properties[dateCol.value] && !toIsoDate(f.properties[dateCol.value])).length)

async function pick(f) {
  if (!f) return
  err.value = ''; reading.value = true; file.value = f; features.value = []
  try {
    const feats = await readFieldFile(f)
    if (!feats.length) throw new Error('no field boundaries (polygons) found')
    features.value = feats
    name.value = name.value || f.name.replace(/\.\w+$/, '')
    const cols = Object.keys(feats[0].properties || {})
    idCol.value = guessColumn(cols, 'id')
    dateCol.value = guessColumn(cols, 'date')
    cycleCol.value = guessColumn(cols, 'cycle')
  } catch (e) {
    err.value = `Could not read ${f.name}: ${e.message}`
    file.value = null
  } finally { reading.value = false }
}
function clear() { file.value = null; features.value = []; err.value = '' }

async function save() {
  err.value = ''
  if (!name.value.trim()) { err.value = 'Give the field set a name.'; return }
  saving.value = true; progress.value = 0
  const mapped = new Set([idCol.value, dateCol.value, cycleCol.value])
  const rows = features.value.map((f, i) => {
    const p = f.properties || {}
    const attributes = keepOther.value
      ? Object.fromEntries(Object.entries(p).filter(([k, v]) => !mapped.has(k) && v !== null && typeof v !== 'object'))
      : {}
    return {
      field_code: idCol.value && p[idCol.value] != null && p[idCol.value] !== '' ? String(p[idCol.value]) : `F${String(i + 1).padStart(4, '0')}`,
      plant_date: dateCol.value ? toIsoDate(p[dateCol.value]) : null,
      crop_cycle: cycleCol.value && p[cycleCol.value] != null ? String(p[cycleCol.value]).trim().toUpperCase() : null,
      area_ha: f.area_ha,
      geometry: f.geometry,
      attributes,
    }
  })
  try {
    const set = await satelliteService.createFieldSet(
      { name: name.value.trim(), source_file: file.value?.name, id_column: idCol.value || null,
        date_column: dateCol.value || null, cycle_column: cycleCol.value || null },
      rows, p => { progress.value = Math.round(p * 100) })
    emit('saved', set)
  } catch (e) {
    err.value = `Saving failed: ${e.message}`
  } finally { saving.value = false }
}
const selCls = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600'
</script>

<template>
  <UiModal title="Upload fields" width="max-w-2xl" @close="emit('close')">
    <div class="space-y-4 text-sm">
      <div
        v-if="!file" class="rounded-lg border-2 border-dashed p-8 text-center"
        :class="dragging ? 'border-brand-600 bg-brand-50' : 'border-slate-300'"
        @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="dragging = false; pick($event.dataTransfer.files?.[0])"
      >
        <UploadCloud class="mx-auto mb-2 h-8 w-8 text-slate-400" />
        <p class="font-medium text-slate-700">Drop a file here or choose one</p>
        <p class="mb-3 mt-1 text-xs text-slate-500">Shapefile (.zip), GeoJSON, KML / KMZ, or CSV with a WKT column</p>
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
            <template v-else>{{ features.length }} fields, {{ totalArea.toFixed(1) }} ha</template>
          </p>
        </div>
        <button class="rounded p-1 text-slate-500 hover:bg-slate-200" title="Remove file" :disabled="saving" @click="clear"><X class="h-4 w-4" /></button>
      </div>

      <template v-if="features.length">
        <label class="block text-slate-600">Field set name
          <input v-model="name" :class="selCls" maxlength="120" />
        </label>
        <div class="grid gap-3 sm:grid-cols-3">
          <label class="block text-slate-600">Field ID column
            <select v-model="idCol" :class="selCls"><option value="">Number them (F0001…)</option><option v-for="c in columns" :key="c" :value="c">{{ c }}</option></select>
          </label>
          <label class="block text-slate-600">Plant / ratoon date column
            <select v-model="dateCol" :class="selCls"><option value="">None</option><option v-for="c in columns" :key="c" :value="c">{{ c }}</option></select>
          </label>
          <label class="block text-slate-600">Crop cycle column
            <select v-model="cycleCol" :class="selCls"><option value="">None</option><option v-for="c in columns" :key="c" :value="c">{{ c }}</option></select>
          </label>
        </div>
        <p class="text-xs text-slate-500">The plant / ratoon date and crop cycle are needed for harvest and season checks.</p>
        <p v-if="badDates" class="rounded-md bg-amber-50 px-3 py-2 text-amber-800">{{ badDates }} fields have a date that could not be read. They will be saved without a date.</p>

        <div class="overflow-hidden rounded-md border border-slate-200">
          <table class="w-full text-sm">
            <thead class="bg-slate-100 text-xs uppercase text-slate-700">
              <tr><th class="px-3 py-2 text-left">Field ID</th><th class="px-3 py-2 text-left">Plant / ratoon date</th><th class="px-3 py-2 text-left">Cycle</th><th class="px-3 py-2 text-right">Area (ha)</th></tr>
            </thead>
            <tbody>
              <tr v-for="(p, i) in preview" :key="i" class="border-t border-slate-100">
                <td class="px-3 py-1.5">{{ p.code || '—' }}</td><td class="px-3 py-1.5">{{ p.date || '—' }}</td>
                <td class="px-3 py-1.5">{{ p.cycle || '—' }}</td><td class="px-3 py-1.5 text-right tabular-nums">{{ p.area }}</td>
              </tr>
            </tbody>
          </table>
          <p class="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500">First {{ preview.length }} of {{ features.length }}</p>
        </div>

        <label class="flex items-start gap-2 text-slate-700">
          <input v-model="keepOther" type="checkbox" class="mt-0.5" />
          <span>Also keep the other columns<span class="block text-xs text-slate-500">Off by default. Leave it off if the file has farmer names, phone numbers or ID numbers.</span></span>
        </label>
      </template>

      <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-red-700">{{ err }}</p>
    </div>

    <template #footer>
      <button :class="BTN_OUTLINE" :disabled="saving" @click="emit('close')">Cancel</button>
      <button :class="BTN_PRIMARY" :disabled="!features.length || saving" @click="save">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />{{ saving ? `Saving ${progress}%` : `Save ${features.length || ''} fields` }}
      </button>
    </template>
  </UiModal>
</template>
