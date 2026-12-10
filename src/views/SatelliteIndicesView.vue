<script setup>
// Satellite indices: upload layers, queue index runs and follow their progress.
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { UploadCloud, PlayCircle, Eye, Download, RotateCcw, Ban, Trash2, LogOut, Table2, PlusSquare } from 'lucide-vue-next'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import SupabaseGate from '@/components/satellite/SupabaseGate.vue'
import UploadLayerModal from '@/components/satellite/UploadLayerModal.vue'
import LayerDataModal from '@/components/satellite/LayerDataModal.vue'
import NewRunModal from '@/components/satellite/NewRunModal.vue'
import AddFeaturesModal from '@/components/satellite/AddFeaturesModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { satelliteService, rowsToCsv, downloadText } from '@/services/satelliteService.js'
import { harmonizationLabel, indexInfo, RUN_STATUS_TONE, SAT_INDEX_KEYS } from '@/utils/satelliteIndices.js'
import { fmtDate, fmtDateTime } from '@/utils/format.js'

const router = useRouter()
const route = useRoute()
const gate = ref(null)

const tab = ref(route.query.tab === 'layers' ? 'layers' : 'runs')
const runs = ref([]), layers = ref([]), loading = ref(false), err = ref('')
const search = ref('')
const showUpload = ref(false), showRun = ref(false), runForLayer = ref(''), runGids = ref(null), viewLayer = ref(null), addToLayer = ref(null)
let timer = null

const tabs = computed(() => [
  { label: 'Runs', value: 'runs', count: runs.value.length },
  { label: 'Layers', value: 'layers', count: layers.value.length },
])

async function load() {
  loading.value = true; err.value = ''
  try {
    ;[runs.value, layers.value] = await Promise.all([satelliteService.listRuns(), satelliteService.listLayers()])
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
watch(tab, t => router.replace({ query: t === 'layers' ? { tab: 'layers' } : {} }))

const q = computed(() => search.value.trim().toLowerCase())
const runRows = computed(() => runs.value.filter(r => !q.value ||
  [r.name, r.layers?.name, r.layers?.table_name, `#${r.run_no}`, r.indices.join(' ')].join(' ').toLowerCase().includes(q.value)))
const layerRows = computed(() => layers.value.filter(l => !q.value || [l.name, l.table_name, l.source_file].join(' ').toLowerCase().includes(q.value)))

const runColumns = [
  { key: 'run_no', label: 'Run', sortable: true },
  { key: 'layer', label: 'Layer', sortable: true, sortValue: r => r.layers?.name },
  { key: 'indices', label: 'Indices' },
  { key: 'period', label: 'Dates', sortable: true, sortValue: r => r.start_date },
  { key: 'harmonize', label: 'Harmonised as' },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'created_at', label: 'Queued', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]
const layerColumns = [
  { key: 'name', label: 'Name', sortable: true },
  { key: 'table_name', label: 'Table', sortable: true },
  { key: 'feature_count', label: 'Features', sortable: true, align: 'right' },
  { key: 'columns', label: 'Columns' },
  { key: 'mapped', label: 'PlotNo / ID / date / cycle' },
  { key: 'source_file', label: 'Source file', sortable: true },
  { key: 'created_at', label: 'Uploaded', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]

async function downloadRun(r) {
  try {
    const [rows, status] = await Promise.all([satelliteService.allHarmonized(r.id), satelliteService.fieldStatus(r.id)])
    const codes = Object.fromEntries(status.map(s => [s.gid, { plot_no: s.plot_no, field_code: s.field_code }]))
    const idx = SAT_INDEX_KEYS.filter(k => rows.some(x => x[k] != null))
    downloadText(`run-${r.run_no}-${r.period}-${r.stat}.csv`, rowsToCsv(rows, codes, 'period_start', ['n_scenes', 'clear_fraction'], idx))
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
const layerOptions = l => [
  { label: 'View data', icon: Table2, onClick: () => { viewLayer.value = l } },
  { label: 'Add features', icon: PlusSquare, onClick: () => { addToLayer.value = l } },
  { label: 'New run', icon: PlayCircle, onClick: () => { runForLayer.value = l.id; runGids.value = null; showRun.value = true } },
  { label: 'Delete', icon: Trash2, danger: true,
    onClick: () => confirm(`Delete layer "${l.name}"? Its table ${l.table_name}, its runs and their results will be removed.`) && act(satelliteService.dropLayer, l.id) },
]

function onSaved() { showUpload.value = false; tab.value = 'layers'; load() }
function onCreated() { showRun.value = false; runGids.value = null; tab.value = 'runs'; load() }
function openNewRun() { runForLayer.value = ''; runGids.value = null; showRun.value = true }
function onFeaturesAdded() { load() }
function runAdded(gids) { runForLayer.value = addToLayer.value.id; runGids.value = gids; addToLayer.value = null; showRun.value = true }
</script>

<template>
  <div class="space-y-4">
    <SupabaseGate ref="gate" @ready="load">
      <template #default>
        <UiPageHeader title="Satellite Indices" subtitle="Upload layers, choose indices and dates, and run them on Sentinel-2">
          <button :class="BTN_OUTLINE" @click="showUpload = true"><UploadCloud class="h-4 w-4" /> Upload layer</button>
          <button :class="BTN_PRIMARY" :disabled="!layers.length" @click="openNewRun"><PlayCircle class="h-4 w-4" /> New run</button>
          <button :class="BTN_OUTLINE" title="Sign out of Supabase" @click="gate?.signOut()"><LogOut class="h-4 w-4" /></button>
        </UiPageHeader>

        <div class="rounded-lg border border-slate-200 bg-white">
          <div class="px-4 pt-2"><UiTabs v-model="tab" :tabs="tabs" /></div>
          <div class="flex flex-wrap items-center justify-between gap-3 p-4">
            <UiSearch v-model="search" :placeholder="tab === 'runs' ? 'Search run, layer or index' : 'Search layers or tables'" />
            <p v-if="tab === 'runs' && runs.some(r => r.status === 'QUEUED')" class="text-sm text-slate-500">
              Queued runs are picked up by the worker within about 15 minutes.
            </p>
          </div>
        </div>

        <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>

        <UiDataTable v-if="tab === 'runs'" :columns="runColumns" :rows="runRows" :loading="loading"
          :default-sort="{ key: 'run_no', dir: 'desc' }" empty-text="No runs yet. Upload a layer, then start a new run.">
          <template #cell-run_no="{ row }">
            <span class="whitespace-nowrap font-medium text-slate-900">#{{ row.run_no }}</span>
            <span v-if="row.name" class="ml-1.5 text-slate-600">{{ row.name }}</span>
          </template>
          <template #cell-layer="{ row }">
            <span class="whitespace-nowrap">{{ row.layers?.name || '—' }}</span>
            <span class="ml-1 text-xs text-slate-500">({{ row.feature_gids ? `${row.feature_gids.length} of ${row.layers?.feature_count ?? 0}` : row.layers?.feature_count ?? 0 }})</span>
          </template>
          <template #cell-indices="{ row }">
            <div class="flex flex-wrap gap-1"><UiStatusPill v-for="i in row.indices" :key="i" tone="blue" :label="indexInfo(i).label" /></div>
          </template>
          <template #cell-period="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.start_date) }} to {{ fmtDate(row.end_date) }}</span></template>
          <template #cell-harmonize="{ row }"><span class="whitespace-nowrap">{{ harmonizationLabel(row.period, row.stat) }}</span></template>
          <template #cell-status="{ row }">
            <UiStatusPill :tone="RUN_STATUS_TONE[row.status]" :status="row.status" />
            <span v-if="row.status === 'RUNNING'" class="ml-1.5 text-xs tabular-nums text-slate-500">{{ row.progress }}%</span>
          </template>
          <template #cell-created_at="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDateTime(row.created_at) }}</span></template>
          <template #cell-options="{ row }"><UiRowOptions labelled :items="runOptions(row)" /></template>
        </UiDataTable>

        <UiDataTable v-else :columns="layerColumns" :rows="layerRows" :loading="loading"
          :default-sort="{ key: 'created_at', dir: 'desc' }" empty-text="No layers yet. Use Upload layer.">
          <template #cell-name="{ row }"><span class="whitespace-nowrap font-medium text-slate-900">{{ row.name }}</span></template>
          <template #cell-table_name="{ row }"><span class="whitespace-nowrap font-mono text-xs">{{ row.table_name }}</span></template>
          <template #cell-feature_count="{ row }"><span class="tabular-nums">{{ row.feature_count }}</span></template>
          <template #cell-columns="{ row }"><span class="tabular-nums">{{ (row.columns || []).length }}</span></template>
          <template #cell-mapped="{ row }">
            <span class="whitespace-nowrap font-mono text-xs text-slate-600">{{ [row.plot_no_column || 'generated', row.field_id_column || 'gid', row.plant_date_column || '—', row.crop_cycle_column || '—'].join(' / ') }}</span>
          </template>
          <template #cell-created_at="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDateTime(row.created_at) }}</span></template>
          <template #cell-options="{ row }"><UiRowOptions labelled :items="layerOptions(row)" /></template>
        </UiDataTable>

        <UploadLayerModal v-if="showUpload" @close="showUpload = false" @saved="onSaved" />
        <NewRunModal v-if="showRun" :layer-id="runForLayer" :feature-gids="runGids" @close="showRun = false; runGids = null" @created="onCreated" />
        <AddFeaturesModal v-if="addToLayer" :layer="addToLayer" @close="addToLayer = null" @added="onFeaturesAdded" @run="runAdded" />
        <LayerDataModal v-if="viewLayer" :layer="viewLayer" @close="viewLayer = null" />
      </template>
    </SupabaseGate>
  </div>
</template>
