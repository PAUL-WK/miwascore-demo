<script setup>
// Loan register: loans to farmers, each secured on one or more of the farmer's parcels
import { ref, computed, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { Plus, Eye, User, LogOut } from 'lucide-vue-next'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import SupabaseGate from '@/components/satellite/SupabaseGate.vue'
import NewLoanModal from '@/components/register/NewLoanModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { registerService } from '@/services/registerService.js'
import { kes, fmtDate } from '@/utils/format.js'

const router = useRouter()
const route = useRoute()
const gate = ref(null)

const GROUPS = [
  ['All loans', null], ['Draft', ['DRAFT']], ['In review', ['SUBMITTED', 'UNDER_REVIEW']], ['Approved', ['APPROVED']],
  ['Disbursed', ['DISBURSED']], ['Defaulted', ['DEFAULTED']], ['Repaid / closed', ['REPAID', 'CLOSED']], ['Rejected', ['REJECTED']],
]
const status = ref(route.query.status || null)
const loans = ref([]), loading = ref(false), err = ref(''), search = ref(''), showNew = ref(false)

async function load() {
  loading.value = true; err.value = ''
  try { loans.value = await registerService.loans() } catch (e) { err.value = e.message }
  finally { loading.value = false }
}
watch(status, s => router.replace({ query: s ? { status: s } : {} }))

const tabs = computed(() => GROUPS.map(([label, list]) => ({
  label, value: list ? label : null, count: list ? loans.value.filter(l => list.includes(l.status)).length : loans.value.length,
})))
const rows = computed(() => {
  const list = GROUPS.find(([label]) => label === status.value)?.[1]
  const q = search.value.trim().toLowerCase()
  return loans.value
    .filter(l => !list || list.includes(l.status))
    .filter(l => !q || [l.loan_no, l.farmer_name, l.farmer_no, l.farmer_id_number, l.purpose, ...l.plot_nos].join(' ').toLowerCase().includes(q))
})
const total = computed(() => rows.value.reduce((a, l) => a + Number(l.amount_kes), 0))

const columns = [
  { key: 'loan_no', label: 'Loan No', sortable: true },
  { key: 'farmer_name', label: 'Farmer', sortable: true },
  { key: 'amount_kes', label: 'Amount', sortable: true, align: 'right', sortValue: r => Number(r.amount_kes) },
  { key: 'purpose', label: 'Purpose' },
  { key: 'plot_nos', label: 'Parcels', sortable: true, sortValue: r => r.plot_nos.length },
  { key: 'area_ha', label: 'Area (ha)', sortable: true, align: 'right', sortValue: r => Number(r.area_ha) },
  { key: 'applied_on', label: 'Applied', sortable: true },
  { key: 'due_date', label: 'Due', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]
const options = l => [
  { label: 'View', icon: Eye, onClick: () => router.push(`/register-loan-${l.id}`) },
  { label: 'View farmer', icon: User, onClick: () => router.push(`/register-farmer-${l.farmer_id}`) },
]
function onCreated(l) { showNew.value = false; router.push(`/register-loan-${l.id}`) }
</script>

<template>
  <div class="space-y-4">
    <SupabaseGate ref="gate" @ready="load">
      <template #default>
        <UiPageHeader title="Loan Register" subtitle="Loans to farmers, secured on the parcels they hold">
          <button :class="BTN_PRIMARY" @click="showNew = true"><Plus class="h-4 w-4" /> New loan</button>
          <button :class="BTN_OUTLINE" title="Sign out of Supabase" @click="gate?.signOut()"><LogOut class="h-4 w-4" /></button>
        </UiPageHeader>

        <div class="rounded-lg border border-slate-200 bg-white">
          <div class="px-4 pt-2"><UiTabs v-model="status" :tabs="tabs" /></div>
          <div class="flex flex-wrap items-center justify-between gap-3 p-4">
            <UiSearch v-model="search" placeholder="Search loan, farmer, ID number or PlotNo" />
            <p class="text-sm text-slate-600">{{ rows.length }} loans · {{ kes(total) }}</p>
          </div>
        </div>
        <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>

        <UiDataTable :columns="columns" :rows="rows" row-key="id" :loading="loading" :default-sort="{ key: 'loan_no', dir: 'desc' }"
          empty-text="No loans. Use New loan, or start one from a farmer's record.">
          <template #cell-loan_no="{ row }"><span class="whitespace-nowrap font-mono text-xs font-medium text-slate-900">{{ row.loan_no }}</span></template>
          <template #cell-farmer_name="{ row }">
            <span class="whitespace-nowrap font-medium text-slate-900">{{ row.farmer_name }}</span>
            <span class="ml-1.5 text-xs text-slate-500">{{ row.farmer_no }}</span>
          </template>
          <template #cell-amount_kes="{ row }"><span class="tabular-nums">{{ kes(row.amount_kes) }}</span></template>
          <template #cell-purpose="{ row }">{{ row.purpose || '—' }}</template>
          <template #cell-plot_nos="{ row }"><span class="font-mono text-xs">{{ row.plot_nos.slice(0, 3).join(', ') }}<span v-if="row.plot_nos.length > 3" class="text-slate-500"> +{{ row.plot_nos.length - 3 }}</span></span></template>
          <template #cell-area_ha="{ row }"><span class="tabular-nums">{{ Number(row.area_ha).toFixed(2) }}</span></template>
          <template #cell-applied_on="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.applied_on) }}</span></template>
          <template #cell-due_date="{ row }"><span class="whitespace-nowrap tabular-nums">{{ row.due_date ? fmtDate(row.due_date) : '—' }}</span></template>
          <template #cell-status="{ row }"><UiStatusPill :status="row.status" /></template>
          <template #cell-options="{ row }"><UiRowOptions labelled :items="options(row)" /></template>
        </UiDataTable>

        <NewLoanModal v-if="showNew" @close="showNew = false" @created="onCreated" />
      </template>
    </SupabaseGate>
  </div>
</template>
