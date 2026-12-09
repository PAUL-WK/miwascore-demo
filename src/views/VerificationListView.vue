<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { BadgeCheck, MapPin, RefreshCw, Check, AlertTriangle, X, Plus } from 'lucide-vue-next'
import { creditService } from '@/services/creditService'
import { fmtDate } from '@/utils/format.js'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import { BTN_OUTLINE, BTN_PRIMARY } from '@/components/ui/styles.js'

const router = useRouter()
const rows = ref([])
const loading = ref(true)
const view = ref(null)
const search = ref('')

const RESULT = {
  VERIFIED: { label: 'Verified', tone: 'green' },
  VERIFIED_WITH_FLAGS: { label: 'Verified with flags', tone: 'amber' },
  NOT_VERIFIED: { label: 'Not verified', tone: 'red' },
}
const STEP = { PASS: 'bg-green-600', REVIEW: 'bg-amber-500', FAIL: 'bg-red-600' }
const STEP_NAMES = [['verify', 'Verify'], ['track', 'Track record'], ['size', 'Size and monitor'], ['recover', 'Recover']]

const tabs = computed(() => [
  { label: 'All fields', value: null, count: rows.value.length },
  ...Object.entries(RESULT).map(([value, r]) => ({ label: r.label, value, count: rows.value.filter(x => x.result === value).length })),
])
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value
    .filter(r => !view.value || r.result === view.value)
    .filter(r => !q || [r.parcel_id, r.farmer_name, r.village].some(v => v?.toLowerCase().includes(q)))
})
const columns = [
  { key: 'parcel_id', label: 'Plot No', sortable: true },
  { key: 'village', label: 'Village', sortable: true },
  { key: 'area_ha', label: 'Area (ha)', sortable: true, align: 'right' },
  { key: 'crop', label: 'Crop', sortable: true, sortValue: r => r.crop_age_months },
  { key: 'steps', label: 'Steps' },
  { key: 'loan_limit_kes', label: 'Loan limit (KES)', sortable: true, align: 'right' },
  { key: 'result', label: 'Result', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]
const options = r => [
  { label: 'Open verification', icon: BadgeCheck, onClick: () => router.push(`/verify-${encodeURIComponent(r.parcel_id)}`) },
  { label: 'View field', icon: MapPin, onClick: () => router.push(`/parcel-${encodeURIComponent(r.parcel_id)}`) },
]
async function load() {
  loading.value = true
  try { rows.value = await creditService.listVerifications() } finally { loading.value = false }
}
onMounted(load)
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader title="Field Verification" subtitle="List view of fields checked from satellite">
      <button :class="BTN_OUTLINE" @click="load"><RefreshCw class="h-4 w-4" :class="{ 'animate-spin': loading }" /> Refresh</button>
      <button :class="BTN_PRIMARY" @click="router.push('/field-check')"><Plus class="h-4 w-4" /> New field check</button>
    </UiPageHeader>

    <div class="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <UiTabs v-model="view" :tabs="tabs" />
      <UiSearch v-model="search" placeholder="Search plot, farmer or village" />
    </div>

    <UiDataTable :columns="columns" :rows="filtered" row-key="parcel_id" :loading="loading" empty-text="No fields found." :default-sort="{ key: 'parcel_id', dir: 'asc' }">
      <template #cell-parcel_id="{ row }">
        <p class="whitespace-nowrap font-medium text-slate-900">{{ row.parcel_id }}</p>
        <p class="whitespace-nowrap text-xs text-slate-500">{{ row.farmer_name || 'Unassigned' }}</p>
      </template>
      <template #cell-area_ha="{ row }">
        <span class="tabular-nums">{{ row.area_ha }}</span>
        <p v-if="Math.abs(row.declared_area_ha - row.area_ha) / row.area_ha > 0.1" class="text-xs text-amber-700">declared {{ row.declared_area_ha }}</p>
      </template>
      <template #cell-crop="{ row }">
        <span class="whitespace-nowrap">{{ row.crop_cycle }}</span>
        <p class="whitespace-nowrap text-xs text-slate-500">{{ row.crop_age_months }} months</p>
      </template>
      <template #cell-steps="{ row }">
        <div class="flex items-center gap-1">
          <span v-for="([k, name], i) in STEP_NAMES" :key="k" class="grid h-6 w-6 place-items-center rounded-full text-[11px] font-medium text-white" :class="STEP[row.steps[k]]" :title="`${i + 1}. ${name}: ${row.steps[k] === 'PASS' ? 'passed' : row.steps[k] === 'REVIEW' ? 'review' : 'failed'}`">
            <Check v-if="row.steps[k] === 'PASS'" class="h-3.5 w-3.5" />
            <AlertTriangle v-else-if="row.steps[k] === 'REVIEW'" class="h-3 w-3" />
            <X v-else class="h-3.5 w-3.5" />
          </span>
        </div>
      </template>
      <template #cell-loan_limit_kes="{ row }"><span class="tabular-nums">{{ Math.round(row.loan_limit_kes).toLocaleString('en-KE') }}</span></template>
      <template #cell-result="{ row }"><UiStatusPill :tone="RESULT[row.result].tone" :label="RESULT[row.result].label" /></template>
      <template #cell-options="{ row }"><UiRowOptions :items="options(row)" /></template>
    </UiDataTable>
    <p class="text-xs text-slate-500">Steps: 1 Verify · 2 Track record · 3 Size and monitor · 4 Recover. Last satellite check {{ rows[0] ? fmtDate(rows[0].checked_at) : '' }}.</p>
  </div>
</template>
