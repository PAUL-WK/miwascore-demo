<script setup>
// Import farmers from a CSV: one row per farmer per parcel. Farmers are matched by ID number,
// and attached to parcels by PlotNo. Other columns can be kept as extra details.
import { ref, computed } from 'vue'
import { UploadCloud, FileText, Loader2, X, CheckCircle } from 'lucide-vue-next'
import UiModal from '@/components/ui/UiModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { parseCsv } from '@/utils/fieldFiles.js'
import { registerService } from '@/services/registerService.js'

const emit = defineEmits(['close', 'imported'])

const FIELDS = [
  { key: 'plot_no', label: 'PlotNo', hint: /^plot[_ ]?(no|num|number|code|id)?$|^parcel[_ ]?(no|id)$/i },
  { key: 'full_name', label: 'Name', required: true, hint: /^(full[_ ]?)?name$|^farmer[_ ]?name$|^grower[_ ]?name$/i },
  { key: 'id_number', label: 'ID number', hint: /^(national[_ ]?)?id[_ ]?(no|num|number)?$|^idnumber$/i },
  { key: 'phone', label: 'Contact', hint: /^(phone|contact|mobile|tel|telephone)([_ ]?(no|number))?$/i },
  { key: 'role', label: 'Role on parcel', hint: /^role$|^ownership$/i },
  { key: 'share_pct', label: 'Share (%)', hint: /^share([_ ]?pct|[_ ]?%)?$/i },
]

const file = ref(null), rows = ref([]), cols = ref([]), err = ref(''), dragging = ref(false)
const map = ref({}), keepOthers = ref(true)
const saving = ref(false), progress = ref(0), report = ref(null)

async function pick(f) {
  if (!f) return
  err.value = ''; file.value = f; rows.value = []
  try {
    if (!/\.(csv|txt)$/i.test(f.name)) throw new Error('use a CSV file (in Excel: File > Save As > CSV)')
    const data = parseCsv((await f.text()).replace(/^\uFEFF/, ''))
    if (!data.length) throw new Error('the file has no rows')
    rows.value = data
    cols.value = Object.keys(data[0])
    map.value = Object.fromEntries(FIELDS.map(fd => [fd.key, cols.value.find(c => fd.hint.test(c.trim())) || '']))
  } catch (e) { err.value = `Could not read ${f.name}: ${e.message}`; file.value = null }
}
const others = computed(() => cols.value.filter(c => !Object.values(map.value).includes(c)))
const payload = computed(() => rows.value.map(r => {
  const out = Object.fromEntries(FIELDS.map(fd => [fd.key, map.value[fd.key] ? String(r[map.value[fd.key]] ?? '').trim() : '']))
  if (out.share_pct) out.share_pct = out.share_pct.replace('%', '')
  out.attributes = keepOthers.value ? Object.fromEntries(others.value.filter(c => r[c] !== '' && r[c] != null).map(c => [c, r[c]])) : {}
  return out
}))
const preview = computed(() => payload.value.slice(0, 5))
const farmersInFile = computed(() => new Set(payload.value.map(p => p.id_number || `${p.full_name.toLowerCase()}|${p.phone}`)).size)

async function save() {
  err.value = ''
  if (!map.value.full_name && !map.value.id_number) return (err.value = 'Choose the Name column (and the ID number column if there is one).')
  const badShare = payload.value.findIndex(p => p.share_pct && !(Number(p.share_pct) > 0 && Number(p.share_pct) <= 100))
  if (badShare >= 0) return (err.value = `Row ${badShare + 1}: share must be a number from 1 to 100.`)
  saving.value = true; progress.value = 0
  try {
    report.value = await registerService.importFarmers(payload.value, p => { progress.value = Math.round(p * 100) })
    emit('imported', report.value)
  } catch (e) { err.value = `Import failed: ${e.message}` }
  finally { saving.value = false }
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const inCls = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600'
</script>

<template>
  <UiModal title="Import farmers" width="max-w-4xl" @close="emit('close')">
    <!-- report -->
    <div v-if="report" class="space-y-4 text-sm">
      <div class="flex items-start gap-3 rounded-md bg-green-50 px-4 py-3 text-green-800">
        <CheckCircle class="mt-0.5 h-5 w-5" />
        <div>
          <p class="font-medium">{{ plural(report.rows, 'row') }} imported</p>
          <p class="mt-0.5">{{ plural(report.farmers_created, 'new farmer') }}, {{ report.farmers_updated }} updated (same ID number), {{ plural(report.parcels_linked, 'parcel link') }}.</p>
        </div>
      </div>
      <ul class="list-disc space-y-1 pl-5 text-slate-700">
        <li v-if="report.farmers_without_id">{{ plural(report.farmers_without_id, 'new farmer') }} without an ID number. A later import can't match them, so add their ID numbers when you have them.</li>
        <li v-if="report.rows_without_plot">{{ plural(report.rows_without_plot, 'row') }} without a PlotNo; those farmers were saved without a parcel.</li>
      </ul>
      <div v-if="report.unknown_plots.length">
        <p class="mb-1.5 font-medium text-amber-800">{{ plural(report.unknown_plots.length, 'row') }} with a PlotNo that isn't in any layer. The farmer was saved, the parcel was not attached:</p>
        <div class="max-h-48 overflow-auto rounded-md border border-slate-200">
          <table class="w-full text-sm">
            <thead class="sticky top-0 bg-slate-100 text-xs uppercase text-slate-700"><tr><th class="px-3 py-2 text-left">Row</th><th class="px-3 py-2 text-left">PlotNo</th><th class="px-3 py-2 text-left">Farmer</th></tr></thead>
            <tbody><tr v-for="u in report.unknown_plots" :key="u.row" class="border-t border-slate-100"><td class="px-3 py-1.5 tabular-nums">{{ u.row }}</td><td class="px-3 py-1.5 font-mono">{{ u.plot_no }}</td><td class="px-3 py-1.5">{{ u.farmer }}</td></tr></tbody>
          </table>
        </div>
      </div>
      <div v-if="report.skipped.length">
        <p class="mb-1.5 font-medium text-red-700">{{ plural(report.skipped.length, 'row') }} skipped:</p>
        <p class="text-slate-700">{{ report.skipped.slice(0, 20).map(s => `row ${s.row} (${s.reason})`).join(', ') }}<template v-if="report.skipped.length > 20"> …</template></p>
      </div>
    </div>

    <div v-else class="space-y-4 text-sm">
      <div
        v-if="!file" class="rounded-lg border-2 border-dashed p-8 text-center"
        :class="dragging ? 'border-brand-600 bg-brand-50' : 'border-slate-300'"
        @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="dragging = false; pick($event.dataTransfer.files?.[0])"
      >
        <UploadCloud class="mx-auto mb-2 h-8 w-8 text-slate-400" />
        <p class="font-medium text-slate-700">Drop a CSV file here or choose one</p>
        <p class="mb-3 mt-1 text-xs text-slate-500">One row per farmer per parcel, with PlotNo, Name, Contact and ID number. A farmer with three parcels has three rows.</p>
        <label :class="BTN_OUTLINE" class="cursor-pointer">Choose file
          <input type="file" class="hidden" accept=".csv,.txt" @change="pick($event.target.files?.[0])" />
        </label>
      </div>

      <template v-else>
        <div class="flex items-center gap-3 rounded-md border border-slate-200 bg-slate-50 p-3">
          <FileText class="h-7 w-7 text-brand-700" />
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium text-slate-800">{{ file.name }}</p>
            <p class="text-xs text-slate-500">{{ rows.length }} rows, {{ cols.length }} columns, about {{ farmersInFile }} farmers</p>
          </div>
          <button class="rounded p-1 text-slate-500 hover:bg-slate-200" title="Remove file" :disabled="saving" @click="file = null; rows = []"><X class="h-4 w-4" /></button>
        </div>

        <div class="grid gap-3 sm:grid-cols-3">
          <label v-for="fd in FIELDS" :key="fd.key" class="block text-slate-600">{{ fd.label }} column
            <select v-model="map[fd.key]" :class="inCls" class="mt-1">
              <option value="">{{ fd.key === 'role' ? 'None (owner)' : 'None' }}</option>
              <option v-for="c in cols" :key="c" :value="c">{{ c }}</option>
            </select>
          </label>
        </div>
        <label v-if="others.length" class="flex items-start gap-2 text-slate-700">
          <input v-model="keepOthers" type="checkbox" class="mt-0.5" />
          <span>Keep the other columns as extra details: <span class="text-slate-500">{{ others.join(', ') }}</span></span>
        </label>
        <p class="text-xs text-slate-500">Farmers with an ID number that is already in the register are updated, not added again.</p>

        <div>
          <p class="mb-1.5 text-slate-600">First rows</p>
          <div class="overflow-auto rounded-md border border-slate-200">
            <table class="w-full text-sm">
              <thead class="bg-slate-100 text-xs uppercase text-slate-700"><tr><th v-for="fd in FIELDS" :key="fd.key" class="whitespace-nowrap px-3 py-2 text-left">{{ fd.label }}</th><th class="px-3 py-2 text-left">Extra</th></tr></thead>
              <tbody>
                <tr v-for="(p, i) in preview" :key="i" class="border-t border-slate-100">
                  <td v-for="fd in FIELDS" :key="fd.key" class="whitespace-nowrap px-3 py-1.5" :class="fd.key === 'plot_no' ? 'font-mono' : ''">{{ p[fd.key] || '—' }}</td>
                  <td class="max-w-[14rem] truncate px-3 py-1.5 text-slate-500">{{ Object.keys(p.attributes).length ? Object.entries(p.attributes).map(([k, v]) => `${k}: ${v}`).join(', ') : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>
      <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-red-700">{{ err }}</p>
    </div>

    <template #footer>
      <button v-if="report" :class="BTN_PRIMARY" @click="emit('close')">Done</button>
      <template v-else>
        <button :class="BTN_OUTLINE" :disabled="saving" @click="emit('close')">Cancel</button>
        <button :class="BTN_PRIMARY" :disabled="!rows.length || saving" @click="save">
          <Loader2 v-if="saving" class="h-4 w-4 animate-spin" />{{ saving ? `Importing ${progress}%` : `Import ${rows.length || ''} rows` }}
        </button>
      </template>
    </template>
  </UiModal>
</template>
