<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Eye, MapPin, RefreshCw } from 'lucide-vue-next'
import { useCreditStore } from '@/stores/creditStore'
import { fmtDate } from '@/utils/format.js'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import { BTN_OUTLINE } from '@/components/ui/styles.js'

const router = useRouter()
const creditStore = useCreditStore()
const view = ref('open')
const search = ref('')

const TYPE = {
  CHS_THRESHOLD_BREACH:  { label: 'Crop health drop',  tone: 'red' },
  YIELD_BELOW_REPAYMENT: { label: 'Yield cover',       tone: 'red' },
  RISK_EVENT_CRITICAL:   { label: 'Side-selling risk', tone: 'red' },
  MILESTONE_OVERDUE:     { label: 'Tranche held',      tone: 'amber' },
}
const all = computed(() => creditStore.openAlerts)
const tabs = computed(() => [
  { label: 'Open', value: 'open', count: all.value.filter(a => !a.resolved).length },
  { label: 'Resolved', value: 'resolved', count: all.value.filter(a => a.resolved).length },
  { label: 'All alerts', value: 'all', count: all.value.length },
])
const rows = computed(() => {
  const q = search.value.trim().toLowerCase()
  return all.value
    .filter(a => view.value === 'all' || (view.value === 'open' ? !a.resolved : a.resolved))
    .filter(a => !q || [a.farmerName, a.parcelId, a.message, TYPE[a.alertType]?.label].some(v => v?.toLowerCase().includes(q)))
})
const columns = [
  { key: 'dateCreated', label: 'Raised', sortable: true },
  { key: 'alertType', label: 'Type', sortable: true, sortValue: r => TYPE[r.alertType]?.label },
  { key: 'farmerName', label: 'Borrower', sortable: true },
  { key: 'parcelId', label: 'Field', sortable: true },
  { key: 'exposureKes', label: 'Exposure (KES)', sortable: true, align: 'right' },
  { key: 'message', label: 'Details', class: 'max-w-[440px]' },
  { key: 'resolved', label: 'Status', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]
const options = a => [
  { label: 'View loan', icon: Eye, onClick: () => router.push(`/loan-${a.loanApplicationId}`) },
  { label: 'View field', icon: MapPin, onClick: () => router.push(`/parcel-${encodeURIComponent(a.parcelId)}`), hidden: !a.parcelId },
]
onMounted(() => creditStore.fetchOpenAlerts())
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader title="Covenant Alerts" subtitle="List view of covenant alerts">
      <button :class="BTN_OUTLINE" @click="creditStore.fetchOpenAlerts()"><RefreshCw class="h-4 w-4" :class="{ 'animate-spin': creditStore.isLoading }" /> Refresh</button>
    </UiPageHeader>

    <div class="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <UiTabs v-model="view" :tabs="tabs" />
      <UiSearch v-model="search" placeholder="Search" />
    </div>

    <UiDataTable
      :columns="columns" :rows="rows" :loading="creditStore.isLoading && !all.length"
      :default-sort="{ key: 'dateCreated', dir: 'desc' }" empty-text="No alerts found."
    >
      <template #cell-dateCreated="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.dateCreated) }}</span></template>
      <template #cell-alertType="{ row }"><UiStatusPill :tone="TYPE[row.alertType]?.tone" :label="TYPE[row.alertType]?.label || row.alertType" /></template>
      <template #cell-farmerName="{ row }"><span class="whitespace-nowrap font-medium text-slate-900">{{ row.farmerName || '—' }}</span></template>
      <template #cell-parcelId="{ row }"><span class="whitespace-nowrap">{{ row.parcelId }}</span></template>
      <template #cell-exposureKes="{ row }"><span class="tabular-nums">{{ row.exposureKes != null ? Math.round(row.exposureKes).toLocaleString('en-KE') : '—' }}</span></template>
      <template #cell-message="{ row }"><p class="line-clamp-2 text-slate-600" :title="row.message">{{ row.message }}</p></template>
      <template #cell-resolved="{ row }"><UiStatusPill :status="row.resolved ? 'RESOLVED' : 'OPEN'" /></template>
      <template #cell-options="{ row }"><UiRowOptions :items="options(row)" /></template>
    </UiDataTable>
  </div>
</template>
