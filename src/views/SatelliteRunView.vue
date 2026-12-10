<script setup>
// One satellite run as a record: summary, per-field results, and the trend for a chosen field.
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ArrowLeft, Download, RotateCcw, Ban, LineChart } from 'lucide-vue-next'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSectionCard from '@/components/ui/UiSectionCard.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import SupabaseGate from '@/components/satellite/SupabaseGate.vue'
import IndexTrendChart from '@/components/satellite/IndexTrendChart.vue'
import { BTN_OUTLINE } from '@/components/ui/styles.js'
import { satelliteService, rowsToCsv, downloadText } from '@/services/satelliteService.js'
import { harmonizationLabel, indexInfo, SAT_INDEX_KEYS, RUN_STATUS_TONE, CONFIDENCE_TONE, DATE_CHECK_TONE, STAGE_TONE } from '@/utils/satelliteIndices.js'
import { fmtDate, fmtDateTime } from '@/utils/format.js'

const props = defineProps({ runId: { type: String, required: true } })
const router = useRouter()
const route = useRoute()

const run = ref(null), err = ref(''), loading = ref(true)
const summaries = ref([]), loadingSummaries = ref(false)
const tab = ref(route.query.tab || 'summary')
const fieldId = ref(route.query.field ? Number(route.query.field) : null)
const values = ref([]), harvests = ref([]), seasonRows = ref([]), loadingTrend = ref(false)
const search = ref(''), fConf = ref(''), fCheck = ref(''), fStage = ref('')
let timer = null

const active = computed(() => run.value && (run.value.status === 'QUEUED' || run.value.status === 'RUNNING'))
const done = computed(() => run.value?.status === 'DONE')
const seasons = computed(() => !!run.value?.detect_seasons)
const monthly = computed(() => run.value?.period === 'month')
// the run's indices, plus NDRE when it was added for harvest detection
const shownIndices = computed(() => SAT_INDEX_KEYS.filter(k => (run.value?.indices || []).includes(k) || values.value.some(v => v[k] != null)))
const indexLabels = computed(() => shownIndices.value.map(k => indexInfo(k).label))

const tabs = computed(() => [
  { label: 'Summary', value: 'summary' },
  { label: 'Fields', value: 'fields', count: done.value ? summaries.value.length : null },
  { label: 'Trend', value: 'trend' },
])

async function loadRun() {
  try { run.value = await satelliteService.getRun(props.runId); err.value = '' }
  catch (e) { err.value = e.message }
  finally { loading.value = false }
  clearTimeout(timer)
  if (active.value) timer = setTimeout(loadRun, 15000)
  else if (done.value && !summaries.value.length) loadSummaries()
}
async function loadSummaries() {
  loadingSummaries.value = true
  try {
    summaries.value = (await satelliteService.fieldStatus(props.runId)).map(s => ({ ...s, code: s.field_code }))
    if (!fieldId.value && summaries.value.length) fieldId.value = summaries.value[0].gid
  } catch (e) { err.value = e.message }
  finally { loadingSummaries.value = false }
}
async function loadTrend() {
  if (!fieldId.value || !done.value) return
  loadingTrend.value = true
  try {
    ;[values.value, harvests.value, seasonRows.value] = await Promise.all([
      satelliteService.harmonized(props.runId, fieldId.value),
      satelliteService.harvests(props.runId, fieldId.value),
      satelliteService.seasons(props.runId, fieldId.value),
    ])
  } catch (e) { err.value = e.message }
  finally { loadingTrend.value = false }
}
watch([fieldId, done], loadTrend)
watch([tab, fieldId], () => router.replace({ query: { ...(tab.value !== 'summary' ? { tab: tab.value } : {}), ...(fieldId.value ? { field: fieldId.value } : {}) } }))
onBeforeUnmount(() => clearTimeout(timer))

const count = (k, v) => summaries.value.filter(s => s[k] === v).length
const overview = computed(() => {
  if (!summaries.value.length) return null
  return {
    withData: summaries.value.filter(s => s.periods_with_data > 0).length,
    high: count('cane_confidence', 'high'), medium: count('cane_confidence', 'medium'), low: count('cane_confidence', 'low'),
    match: count('date_check', 'match'), partial: count('date_check', 'partial'), mismatch: count('date_check', 'mismatch'),
    noData: count('date_check', 'no data') + count('date_check', 'no date'),
    due: count('stage', 'harvest due'), overdue: count('stage', 'overdue'),
    outdated: summaries.value.filter(s => s.harvests_after_record > 0).length,
  }
})

const rows = computed(() => {
  const q = search.value.trim().toLowerCase()
  return summaries.value.filter(s => (!q || String(s.code).toLowerCase().includes(q)) &&
    (!fConf.value || s.cane_confidence === fConf.value) && (!fCheck.value || s.date_check === fCheck.value) &&
    (!fStage.value || s.stage === fStage.value))
})
const columns = computed(() => [
  { key: 'plot_no', label: 'PlotNo', sortable: true },
  { key: 'code', label: 'Field', sortable: true },
  { key: 'recorded_cycle', label: 'Recorded cycle', sortable: true },
  { key: 'recorded_plant_date', label: 'Recorded date', sortable: true },
  { key: 'periods_with_data', label: monthly.value ? 'Months with data' : 'Periods with data', sortable: true, align: 'right' },
  { key: 'latest', label: 'Latest values' },
  ...(seasons.value ? [
    { key: 'harvests_detected', label: 'Harvests', sortable: true, align: 'right' },
    { key: 'date_check', label: 'Date check', sortable: true },
    { key: 'cycle_now', label: 'Cycle now', sortable: true },
    { key: 'stage', label: 'Stage', sortable: true },
    { key: 'expected_harvest_typical', label: 'Expected harvest', sortable: true },
    { key: 'cane_confidence', label: 'Cane confidence', sortable: true, sortValue: r => ({ high: 0, medium: 1, low: 2 })[r.cane_confidence] },
  ] : []),
  { key: 'options', label: 'Options', align: 'right' },
])
const fieldOptions = r => [{ label: 'View trend', icon: LineChart, onClick: () => { fieldId.value = r.gid; tab.value = 'trend' } }]

const current = computed(() => summaries.value.find(s => s.gid === fieldId.value) || null)
const sortedFields = computed(() => [...summaries.value].sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true })))
const latestText = l => !l ? '—' : SAT_INDEX_KEYS.filter(k => l[k] != null)
  .map(k => `${indexInfo(k).label} ${Number(l[k]).toFixed(indexInfo(k).axis === 'ci' ? 2 : 3)}`).join(' · ') || '—'

const codes = computed(() => Object.fromEntries(summaries.value.map(s => [s.gid, { plot_no: s.plot_no, field_code: s.field_code }])))
const usedIdx = rows => SAT_INDEX_KEYS.filter(k => rows.some(x => x[k] != null))
async function downloadHarmonized() {
  try {
    const rows = await satelliteService.allHarmonized(props.runId)
    downloadText(`run-${run.value.run_no}-${run.value.period}-${run.value.stat}.csv`,
      rowsToCsv(rows, codes.value, 'period_start', ['n_scenes', 'clear_fraction'], usedIdx(rows)))
  } catch (e) { err.value = e.message }
}
async function downloadRaw() {
  try {
    const rows = await satelliteService.allRaw(props.runId)
    downloadText(`run-${run.value.run_no}-scenes.csv`,
      rowsToCsv(rows, codes.value, 'scene_date', ['satellite', 'clear_pixels', 'field_pixels', 'clear_fraction'], usedIdx(rows)))
  } catch (e) { err.value = e.message }
}
function downloadSummary() {
  const cols = ['gid', 'plot_no', 'code', 'recorded_cycle', 'recorded_plant_date', 'area_ha', 'periods_with_data', 'periods_total', 'harvests_detected', 'harvests_after_record',
    'date_check', 'cycle_now', 'current_season_start', 'current_age_months', 'stage', 'expected_harvest_from',
    'expected_harvest_typical', 'expected_harvest_to', 'cane_confidence']
  const esc = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const csv = [cols.map(c => (c === 'code' ? 'field_code' : c)).join(','), ...summaries.value.map(s => cols.map(c => esc(s[c])).join(','))].join('\n')
  downloadText(`run-${run.value.run_no}-field-status.csv`, csv)
}
async function again() {
  try { const r = await satelliteService.runAgain(run.value); router.push(`/satellite-run-${r.id}`) } catch (e) { err.value = e.message }
}
async function cancel() {
  try { await satelliteService.cancelRun(run.value.id); await loadRun() } catch (e) { err.value = e.message }
}
watch(() => props.runId, () => { summaries.value = []; values.value = []; harvests.value = []; seasonRows.value = []; fieldId.value = null; tab.value = 'summary'; loading.value = true; loadRun() })
const selCls = 'rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600'
</script>

<template>
  <div class="space-y-4">
    <SupabaseGate @ready="loadRun">
      <template #default>
        <UiPageHeader>
          <template #title>
            <button class="mr-2 inline-flex align-middle text-slate-500 hover:text-brand-700" title="Back to runs" @click="router.push('/satellite')"><ArrowLeft class="h-5 w-5" /></button>
            Run #{{ run?.run_no ?? '…' }}<span v-if="run?.name" class="font-normal text-slate-600"> · {{ run.name }}</span>
          </template>
          <template #subtitle>
            <template v-if="run">{{ run.layers?.name }} · {{ fmtDate(run.start_date) }} to {{ fmtDate(run.end_date) }} · {{ harmonizationLabel(run.period, run.stat) }}</template>
          </template>
          <template v-if="run">
            <UiStatusPill :tone="RUN_STATUS_TONE[run.status]" :status="run.status" />
            <button v-if="done" :class="BTN_OUTLINE" @click="downloadHarmonized"><Download class="h-4 w-4" /> Harmonised CSV</button>
            <button v-if="done" :class="BTN_OUTLINE" @click="downloadRaw"><Download class="h-4 w-4" /> Scenes CSV</button>
            <button v-if="done" :class="BTN_OUTLINE" @click="downloadSummary"><Download class="h-4 w-4" /> Field status CSV</button>
            <button v-if="active" :class="BTN_OUTLINE" @click="cancel"><Ban class="h-4 w-4" /> Cancel</button>
            <button v-else :class="BTN_OUTLINE" @click="again"><RotateCcw class="h-4 w-4" /> Run again</button>
          </template>
        </UiPageHeader>

        <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>

        <div v-if="run" class="rounded-lg border border-slate-200 bg-white">
          <div class="px-4 pt-2"><UiTabs v-model="tab" :tabs="tabs" /></div>

          <!-- Summary -->
          <div v-if="tab === 'summary'" class="space-y-5 p-4">
            <div v-if="active" class="rounded-md bg-violet-50 px-4 py-3 text-sm text-violet-800">
              <div class="mb-2 flex justify-between"><span>{{ run.status === 'QUEUED' ? 'Waiting for the worker (it checks every 15 minutes)' : run.message }}</span><span class="tabular-nums">{{ run.progress }}%</span></div>
              <div class="h-2 overflow-hidden rounded bg-violet-100"><div class="h-full bg-violet-600 transition-all" :style="{ width: run.progress + '%' }" /></div>
            </div>
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <UiReadField label="Layer" :value="run.layers?.name" />
              <UiReadField label="Table" :value="run.layers?.table_name" />
              <UiReadField label="Fields" :value="run.feature_gids ? `${run.feature_gids.length} of ${run.layers?.feature_count} (chosen features)` : run.layers?.feature_count" />
              <UiReadField label="Indices" :value="run.indices.map(i => indexInfo(i).label).join(', ')" />
              <UiReadField label="Harmonised as" :value="harmonizationLabel(run.period, run.stat)" />
              <UiReadField label="From" :value="fmtDate(run.start_date)" />
              <UiReadField label="To" :value="fmtDate(run.end_date)" />
              <UiReadField label="Cloud screening (Cloud Score+)" :value="run.cloud_threshold" />
              <UiReadField label="Minimum clear share of field" :value="`${Math.round(run.min_clear_fraction * 100)}%`" />
              <UiReadField label="Harvests and seasons" :value="run.detect_seasons ? 'Yes' : 'No'" />
              <UiReadField label="Sentinel-2 dates used" :value="run.scenes_used" />
              <UiReadField label="Harmonised rows saved" :value="run.rows_saved" />
              <UiReadField label="Status"><UiStatusPill :tone="RUN_STATUS_TONE[run.status]" :status="run.status" /></UiReadField>
              <UiReadField label="Queued" :value="fmtDateTime(run.created_at)" />
              <UiReadField label="Started" :value="run.started_at ? fmtDateTime(run.started_at) : null" />
              <UiReadField label="Finished" :value="run.finished_at ? fmtDateTime(run.finished_at) : null" />
              <UiReadField label="Message" :value="run.message" />
            </div>

            <UiSectionCard v-if="done && seasons && overview" title="Results">
              <div class="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div><p class="mb-1.5 text-slate-600">Fields with clear data</p><p class="text-xl tabular-nums text-slate-900">{{ overview.withData }} / {{ summaries.length }}</p></div>
                <div><p class="mb-1.5 text-slate-600">Cane confidence</p>
                  <div class="flex flex-wrap gap-1.5"><UiStatusPill tone="green" :label="`High ${overview.high}`" /><UiStatusPill tone="amber" :label="`Medium ${overview.medium}`" /><UiStatusPill tone="red" :label="`Low ${overview.low}`" /></div></div>
                <div><p class="mb-1.5 text-slate-600">Recorded date check</p>
                  <div class="flex flex-wrap gap-1.5"><UiStatusPill tone="green" :label="`Match ${overview.match}`" /><UiStatusPill tone="amber" :label="`Partial ${overview.partial}`" /><UiStatusPill tone="red" :label="`Mismatch ${overview.mismatch}`" /><UiStatusPill tone="slate" :label="`No data ${overview.noData}`" /></div></div>
                <div><p class="mb-1.5 text-slate-600">Harvest timing</p>
                  <div class="flex flex-wrap gap-1.5"><UiStatusPill tone="amber" :label="`Due ${overview.due}`" /><UiStatusPill tone="red" :label="`Overdue ${overview.overdue}`" /><UiStatusPill tone="violet" :label="`Record out of date ${overview.outdated}`" /></div></div>
              </div>
            </UiSectionCard>
          </div>

          <!-- Fields -->
          <div v-else-if="tab === 'fields'" class="space-y-4 p-4">
            <p v-if="!done" class="text-sm text-slate-500">Results appear here when the run has finished.</p>
            <template v-else>
              <div class="flex flex-wrap items-center gap-3">
                <UiSearch v-model="search" placeholder="Search field ID" />
                <template v-if="seasons">
                  <select v-model="fConf" :class="selCls"><option value="">All confidence</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
                  <select v-model="fCheck" :class="selCls"><option value="">All date checks</option><option v-for="v in ['match','partial','mismatch','no data','no date']" :key="v" :value="v">{{ v }}</option></select>
                  <select v-model="fStage" :class="selCls"><option value="">All stages</option><option v-for="v in ['growing','harvest due','overdue','not cane-like','unknown']" :key="v" :value="v">{{ v }}</option></select>
                </template>
              </div>
              <UiDataTable :columns="columns" :rows="rows" row-key="gid" :loading="loadingSummaries" :default-sort="{ key: 'code', dir: 'asc' }" empty-text="No fields match.">
                <template #cell-plot_no="{ row }"><span class="whitespace-nowrap font-mono text-xs text-slate-700">{{ row.plot_no || '—' }}</span></template>
                <template #cell-code="{ row }"><span class="whitespace-nowrap font-medium text-slate-900">{{ row.code }}</span></template>
                <template #cell-recorded_cycle="{ row }"><span class="whitespace-nowrap">{{ row.recorded_cycle || '—' }}</span></template>
                <template #cell-recorded_plant_date="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.recorded_plant_date) }}</span></template>
                <template #cell-periods_with_data="{ row }"><span class="tabular-nums">{{ row.periods_with_data }}<span v-if="row.periods_total" class="text-slate-400"> / {{ row.periods_total }}</span></span></template>
                <template #cell-latest="{ row }"><span class="whitespace-nowrap tabular-nums text-slate-600">{{ latestText(row.latest) }}</span></template>
                <template #cell-harvests_detected="{ row }"><span class="tabular-nums">{{ row.harvests_detected ?? '—' }}</span></template>
                <template #cell-date_check="{ row }"><UiStatusPill :tone="DATE_CHECK_TONE[row.date_check]" :label="row.date_check || '—'" /></template>
                <template #cell-cycle_now="{ row }">
                  <span class="whitespace-nowrap">{{ row.cycle_now || '—' }}</span>
                  <UiStatusPill v-if="row.harvests_after_record > 0" class="ml-1.5" tone="violet" label="not in record" />
                </template>
                <template #cell-stage="{ row }"><UiStatusPill :tone="STAGE_TONE[row.stage]" :label="row.stage || '—'" /></template>
                <template #cell-expected_harvest_typical="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.expected_harvest_typical) }}</span></template>
                <template #cell-cane_confidence="{ row }"><UiStatusPill :tone="CONFIDENCE_TONE[row.cane_confidence]" :label="row.cane_confidence || '—'" /></template>
                <template #cell-options="{ row }"><UiRowOptions labelled :items="fieldOptions(row)" /></template>
              </UiDataTable>
            </template>
          </div>

          <!-- Trend -->
          <div v-else class="space-y-4 p-4">
            <p v-if="!done" class="text-sm text-slate-500">The trend appears here when the run has finished.</p>
            <template v-else>
              <label class="block max-w-sm text-sm text-slate-600">Field
                <select v-model.number="fieldId" :class="selCls" class="mt-1 w-full">
                  <option v-for="s in sortedFields" :key="s.gid" :value="s.gid">{{ s.plot_no ? `${s.plot_no} · ` : "" }}{{ s.code ?? s.gid }}</option>
                </select>
              </label>

              <div v-if="current" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <UiReadField label="Recorded cycle" :value="current.recorded_cycle" />
                <UiReadField label="Recorded plant / ratoon date" :value="current.recorded_plant_date ? fmtDate(current.recorded_plant_date) : null" />
                <template v-if="seasons">
                  <UiReadField label="Date check"><UiStatusPill :tone="DATE_CHECK_TONE[current.date_check]" :label="current.date_check || '—'" /></UiReadField>
                  <UiReadField label="Cane confidence"><UiStatusPill :tone="CONFIDENCE_TONE[current.cane_confidence]" :label="current.cane_confidence || '—'" /></UiReadField>
                  <UiReadField label="Cycle now" :value="current.cycle_now" />
                  <UiReadField label="Current season started" :value="current.current_season_start ? fmtDate(current.current_season_start) : null" />
                  <UiReadField label="Stage"><UiStatusPill :tone="STAGE_TONE[current.stage]" :label="current.stage || '—'" /></UiReadField>
                  <UiReadField label="Expected harvest" :value="current.expected_harvest_from ? `${fmtDate(current.expected_harvest_from)} to ${fmtDate(current.expected_harvest_to)}` : null" />
                </template>
              </div>

              <UiSectionCard :title="`${indexLabels.join(', ')}: ${harmonizationLabel(run.period, run.stat).toLowerCase()}`">
                <p v-if="loadingTrend" class="text-sm text-slate-500">Loading…</p>
                <p v-else-if="!values.length" class="text-sm text-slate-500">No clear scenes for this field in the period.</p>
                <template v-else>
                  <IndexTrendChart :values="values" :indices="shownIndices" :monthly="monthly"
                    :recorded-date="current?.recorded_plant_date" :harvests="harvests"
                    :expected="current?.expected_harvest_from ? [current.expected_harvest_from, current.expected_harvest_to] : null" />
                  <p class="mt-2 text-xs text-slate-500">Dashed line: recorded plant / ratoon date. Red: detected harvest and its date window. Yellow: expected harvest window.</p>
                </template>
              </UiSectionCard>

              <UiSectionCard v-if="seasons" title="Detected harvests">
                <p v-if="!harvests.length" class="text-sm text-slate-500">None detected in the period.</p>
                <table v-else class="w-full text-sm">
                  <thead class="bg-slate-100 text-xs uppercase text-slate-700"><tr>
                    <th class="px-3 py-2 text-left">Estimated date</th><th class="px-3 py-2 text-left">Window</th>
                    <th class="px-3 py-2 text-right">Days</th><th class="px-3 py-2 text-right">NDRE before</th><th class="px-3 py-2 text-right">NDRE after</th>
                  </tr></thead>
                  <tbody><tr v-for="h in harvests" :key="h.id" class="border-t border-slate-100">
                    <td class="px-3 py-2 tabular-nums">{{ fmtDate(h.harvest_date) }}</td>
                    <td class="px-3 py-2 tabular-nums">{{ fmtDate(h.window_start) }} to {{ fmtDate(h.window_end) }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ h.window_days }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ h.ndre_before }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ h.ndre_after ?? '—' }}</td>
                  </tr></tbody>
                </table>
              </UiSectionCard>

              <UiSectionCard v-if="seasons" title="Seasons">
                <p v-if="!seasonRows.length" class="text-sm text-slate-500">No seasons: the field has no recorded plant / ratoon date.</p>
                <table v-else class="w-full text-sm">
                  <thead class="bg-slate-100 text-xs uppercase text-slate-700"><tr>
                    <th class="px-3 py-2 text-left">No</th><th class="px-3 py-2 text-left">Cycle</th><th class="px-3 py-2 text-left">Start</th>
                    <th class="px-3 py-2 text-left">End</th><th class="px-3 py-2 text-left">Status</th><th class="px-3 py-2 text-right">Months</th>
                    <th class="px-3 py-2 text-right">Peak NDRE</th><th class="px-3 py-2 text-right">Weeks at full canopy</th>
                  </tr></thead>
                  <tbody><tr v-for="x in seasonRows" :key="x.id" class="border-t border-slate-100">
                    <td class="px-3 py-2 tabular-nums">{{ x.season_no }}</td>
                    <td class="px-3 py-2">{{ x.crop_cycle || '—' }}</td>
                    <td class="px-3 py-2 tabular-nums">{{ fmtDate(x.start_date) }}</td>
                    <td class="px-3 py-2 tabular-nums">{{ x.end_date ? fmtDate(x.end_date) : '—' }}</td>
                    <td class="px-3 py-2"><UiStatusPill :tone="x.status === 'current' ? 'blue' : 'slate'" :label="x.status" /></td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ x.length_months }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ x.peak_ndre ?? '—' }}</td>
                    <td class="px-3 py-2 text-right tabular-nums">{{ x.weeks_full_canopy }}</td>
                  </tr></tbody>
                </table>
              </UiSectionCard>
            </template>
          </div>
        </div>
        <p v-else-if="loading" class="text-sm text-slate-500">Loading…</p>
      </template>
    </SupabaseGate>
  </div>
</template>
