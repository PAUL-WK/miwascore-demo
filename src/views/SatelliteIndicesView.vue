<script setup>
// Satellite indices: upload field sets, queue runs and follow their progress.
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { UploadCloud, PlayCircle, Eye, Download, RotateCcw, Ban, Trash2, LogOut } from 'lucide-vue-next'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import SupabaseGate from '@/components/satellite/SupabaseGate.vue'
import UploadFieldSetModal from '@/components/satellite/UploadFieldSetModal.vue'
import NewRunModal from '@/components/satellite/NewRunModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { satelliteService, valuesToCsv, downloadText } from '@/services/satelliteService.js'
import { aggregationLabel, RUN_STATUS_TONE } from '@/utils/satelliteIndices.js'
import { fmtDate, fmtDateTime } from '@/utils/format.js'

const router = useRouter()
const route = useRoute()
const gate = ref(null)

const tab = ref(route.query.tab === 'sets' ? 'sets' : 'runs')
const runs = ref([]), sets = ref([]), loading = ref(false), err = ref('')
const search = ref('')
const showUpload = ref(false), showRun = ref(false), runForSet = ref('')
let timer = null

const tabs = computed(() => [
  { label: 'Runs', value: 'runs', count: runs.value.length },
  { label: 'Field sets', value: 'sets', count: sets.value.length },
])

async function load() {
  loading.value = true; err.value = ''
  try {
    ;[runs.value, sets.value] = await Promise.all([satelliteService.listRuns(), satelliteService.listFieldSets()])
  } catch (e) { err.value = e.message }
  finally { loading.value = false }
}
// refresh quietly while something is queued or running
function schedule() {
  clearTimeout(timer)
  if (runs.value.some(r => r.status === 'QUEUED' || r.status === 'RUNNING')) {
    timer = setTimeout(async () => {
      try { runs.value = await satelliteService.listRuns() } catch { /* try again next time */ }
      schedule()
    }, 20000)
  }
}
watch(runs, schedule)
onBeforeUnmount(() => clearTimeout(timer))
watch(tab, t => router.replace({ query: t === 'sets' ? { tab: 'sets' } : {} }))

const q = computed(() => search.value.trim().toLowerCase())
const runRows = computed(() => runs.value.filter(r => !q.value ||
  [r.name, r.field_sets?.name, `#${r.run_no}`, r.indices.join(' ')].join(' ').toLowerCase().includes(q.value)))
const setRows = computed(() => sets.value.filter(s => !q.value || [s.name, s.source_file].join(' ').toLowerCase().includes(q.value)))

const runColumns = [
  { key: 'run_no', label: 'Run', sortable: true },
  { key: 'field_set', label: 'Field set', sortable: true, sortValue: r => r.field_sets?.name },
  { key: 'indices', label: 'Indices' },
  { key: 'period', label: 'Period', sortable: true, sortValue: r => r.start_date },
  { key: 'aggregation', label: 'Aggregation', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'created_at', label: 'Queued', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]
const setColumns = [
  { key: 'name', label: 'Name', sortable: true },
  { key: 'field_count', label: 'Fields', sortable: true, align: 'right' },
  { key: 'source_file', label: 'Source file', sortable: true },
  { key: 'columns', label: 'Mapped columns' },
  { key: 'created_at', label: 'Uploaded', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]

async function downloadRun(r) {
  try {
    const rows = await satelliteService.getAllValues(r.id)
    const indices = [...new Set(rows.flatMap(x => Object.keys(x.values || {})))]
    downloadText(`run-${r.run_no}-${r.aggregation}.csv`, valuesToCsv(rows, indices))
  } catch (e) { err.value = e.message }
}
async function act(fn, ...a) {
  try { await fn(...a); await load() } catch (e) { err.value = e.message }
}
const runOptions = r => [
  { label: 'View results', icon: Eye, onClick: () => router.push(`/satellite-run-${r.id}`) },
  { label: 'Download CSV', icon: Download, hidden: r.status !== 'DONE', onClick: () => downloadRun(r) },
  { label: 'Run again', icon: RotateCcw, hidden: r.status === 'QUEUED' || r.status === 'RUNNING', onClick: () => act(satelliteService.runAgain.bind(satelliteService), r) },
  { label: 'Cancel', icon: Ban, hidden: !(r.status === 'QUEUED' || r.status === 'RUNNING'), onClick: () => act(satelliteService.cancelRun, r.id) },
  { label: 'Delete', icon: Trash2, danger: true, hidden: r.status === 'RUNNING',
    onClick: () => confirm(`Delete run #${r.run_no} and its results?`) && act(satelliteService.deleteRun, r.id) },
]
const setOptions = s => [
  { label: 'New run', icon: PlayCircle, onClick: () => { runForSet.value = s.id; showRun.value = true } },
  { label: 'Delete', icon: Trash2, danger: true,
    onClick: () => confirm(`Delete "${s.name}", its ${s.field_count} fields and every run that used it?`) && act(satelliteService.deleteFieldSet, s.id) },
]

function onSaved() { showUpload.value = false; tab.value = 'sets'; load() }
function onCreated() { showRun.value = false; tab.value = 'runs'; load() }
function openNewRun() { runForSet.value = ''; showRun.value = true }
</script>

<template>
  <div class="space-y-4">
    <SupabaseGate ref="gate" @ready="load">
      <template #default>
        <UiPageHeader title="Satellite Indices" subtitle="Upload fields, pick indices and a period, and run them on Sentinel-2">
          <button :class="BTN_OUTLINE" @click="showUpload = true"><UploadCloud class="h-4 w-4" /> Upload fields</button>
          <button :class="BTN_PRIMARY" :disabled="!sets.length" @click="openNewRun"><PlayCircle class="h-4 w-4" /> New run</button>
          <button :class="BTN_OUTLINE" title="Sign out of Supabase" @click="gate?.signOut()"><LogOut class="h-4 w-4" /></button>
        </UiPageHeader>

        <div class="rounded-lg border border-slate-200 bg-white">
          <div class="px-4 pt-2"><UiTabs v-model="tab" :tabs="tabs" /></div>
          <div class="flex flex-wrap items-center justify-between gap-3 p-4">
            <UiSearch v-model="search" :placeholder="tab === 'runs' ? 'Search run, field set or index' : 'Search field sets'" />
            <p v-if="tab === 'runs' && runs.some(r => r.status === 'QUEUED')" class="text-sm text-slate-500">
              Queued runs are picked up by the worker within about 15 minutes.
            </p>
          </div>
        </div>

        <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>

        <UiDataTable v-if="tab === 'runs'" :columns="runColumns" :rows="runRows" :loading="loading"
          :default-sort="{ key: 'run_no', dir: 'desc' }" empty-text="No runs yet. Upload fields, then start a new run.">
          <template #cell-run_no="{ row }">
            <span class="whitespace-nowrap font-medium text-slate-900">#{{ row.run_no }}</span>
            <span v-if="row.name" class="ml-1.5 text-slate-600">{{ row.name }}</span>
          </template>
          <template #cell-field_set="{ row }">
            <span class="whitespace-nowrap">{{ row.field_sets?.name || '—' }}</span>
            <span class="ml-1 text-xs text-slate-500">({{ row.field_sets?.field_count ?? 0 }})</span>
          </template>
          <template #cell-indices="{ row }">
            <div class="flex flex-wrap gap-1"><UiStatusPill v-for="i in row.indices" :key="i" tone="blue" :label="i" /></div>
          </template>
          <template #cell-period="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.start_date) }} to {{ fmtDate(row.end_date) }}</span></template>
          <template #cell-aggregation="{ row }"><span class="whitespace-nowrap">{{ aggregationLabel(row.aggregation) }}</span></template>
          <template #cell-status="{ row }">
            <UiStatusPill :tone="RUN_STATUS_TONE[row.status]" :status="row.status" />
            <span v-if="row.status === 'RUNNING'" class="ml-1.5 text-xs tabular-nums text-slate-500">{{ row.progress }}%</span>
          </template>
          <template #cell-created_at="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDateTime(row.created_at) }}</span></template>
          <template #cell-options="{ row }"><UiRowOptions labelled :items="runOptions(row)" /></template>
        </UiDataTable>

        <UiDataTable v-else :columns="setColumns" :rows="setRows" :loading="loading"
          :default-sort="{ key: 'created_at', dir: 'desc' }" empty-text="No field sets yet. Use Upload fields.">
          <template #cell-name="{ row }"><span class="whitespace-nowrap font-medium text-slate-900">{{ row.name }}</span></template>
          <template #cell-field_count="{ row }"><span class="tabular-nums">{{ row.field_count }}</span></template>
          <template #cell-columns="{ row }">
            <span class="text-slate-600">{{ [row.id_column && `ID: ${row.id_column}`, row.date_column && `date: ${row.date_column}`, row.cycle_column && `cycle: ${row.cycle_column}`].filter(Boolean).join(', ') || '—' }}</span>
          </template>
          <template #cell-created_at="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDateTime(row.created_at) }}</span></template>
          <template #cell-options="{ row }"><UiRowOptions labelled :items="setOptions(row)" /></template>
        </UiDataTable>

        <UploadFieldSetModal v-if="showUpload" @close="showUpload = false" @saved="onSaved" />
        <NewRunModal v-if="showRun" :field-set-id="runForSet" @close="showRun = false" @created="onCreated" />
      </template>
    </SupabaseGate>
  </div>
</template>
