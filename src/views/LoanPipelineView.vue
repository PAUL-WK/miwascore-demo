<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Eye, MapPin, User, CheckCircle2, XCircle, RefreshCw, BadgeCheck } from 'lucide-vue-next'
import { useCreditStore } from '@/stores/creditStore'
import { kes, fmtDate, bandOf, BAND_STYLE } from '@/utils/format.js'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import { BTN_PRIMARY, BTN_OUTLINE, BTN_DANGER, TONE } from '@/components/ui/styles.js'

const router = useRouter()
const creditStore = useCreditStore()

const status = ref(null)
const search = ref('')

const STATUSES = [
  ['All loans', null], ['Submitted', 'SUBMITTED'], ['Under review', 'UNDER_REVIEW'], ['Approved', 'APPROVED'],
  ['Active', 'ACTIVE'], ['Repaid', 'REPAID'], ['Declined', 'REJECTED'],
]
const all = computed(() => creditStore.portfolio)
const tabs = computed(() => STATUSES.map(([label, value]) => ({ label, value, count: value ? all.value.filter(l => l.status === value).length : all.value.length })))

const rows = computed(() => {
  const q = search.value.trim().toLowerCase()
  return all.value
    .filter(l => !status.value || l.status === status.value)
    .filter(l => !q || [l.farmerName, l.parcelId, l.village, l.loanProductName].some(v => v?.toLowerCase().includes(q)))
    .map(l => ({ ...l, amount: l.approvedAmountKes ?? l.requestedAmountKes, used: l.loanCeilingAtApplication ? (l.approvedAmountKes ?? l.requestedAmountKes) / l.loanCeilingAtApplication : null }))
})

const columns = [
  { key: 'farmerName', label: 'Borrower', sortable: true },
  { key: 'loanProductName', label: 'Product', sortable: true, sortValue: r => r.loanProductName },
  { key: 'amount', label: 'Amount (KES)', sortable: true, align: 'right' },
  { key: 'used', label: 'Of limit', sortable: true, width: '130px' },
  { key: 'creditScoreAtApplication', label: 'MiwaScore', sortable: true, align: 'right' },
  { key: 'submittedAt', label: 'Applied', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]

function optionsFor(l) {
  const open = ['SUBMITTED', 'UNDER_REVIEW'].includes(l.status)
  return [
    { label: 'View loan', icon: Eye, onClick: () => router.push(`/loan-${l.id}`) },
    { label: 'Verify field', icon: BadgeCheck, onClick: () => router.push(`/verify-${encodeURIComponent(l.parcelId)}`) },
    { label: 'View field', icon: MapPin, onClick: () => router.push(`/parcel-${encodeURIComponent(l.parcelId)}`) },
    { label: 'View borrower', icon: User, onClick: () => router.push(`/farmer-${l.farmerId}`), hidden: !l.farmerId },
    { label: 'Approve', icon: CheckCircle2, onClick: () => openApprove(l), hidden: !open },
    { label: 'Decline', icon: XCircle, danger: true, onClick: () => openReject(l), hidden: !open },
  ]
}

async function load() { await creditStore.fetchPortfolio(null, { page: 0, size: 1000 }) }
onMounted(load)

// ── Approve ──────────────────────────────────────────────────────────────────
const approveModal = ref(false)
const approveTarget = ref(null)
const approveForm = ref({ approved_amount_kes: '', interest_rate_annual: '', expected_repayment_date: '' })
function openApprove(loan) {
  approveTarget.value = loan
  approveForm.value = {
    approved_amount_kes: loan.requestedAmountKes,
    interest_rate_annual: loan.interestRateAnnual ? +(loan.interestRateAnnual * 100).toFixed(1) : 14,
    expected_repayment_date: loan.expectedRepaymentDate || '',
  }
  approveModal.value = true
}
async function confirmApprove() {
  await creditStore.approveLoan(approveTarget.value.id, {
    approved_amount_kes: Number(approveForm.value.approved_amount_kes),
    interest_rate_annual: Number(approveForm.value.interest_rate_annual) / 100,
    expected_repayment_date: approveForm.value.expected_repayment_date,
  })
  approveModal.value = false
  await load()
}

// ── Decline ──────────────────────────────────────────────────────────────────
const rejectModal = ref(false)
const rejectTarget = ref(null)
const rejectReason = ref('')
function openReject(loan) { rejectTarget.value = loan; rejectReason.value = ''; rejectModal.value = true }
async function confirmReject() {
  await creditStore.rejectLoan(rejectTarget.value.id, rejectReason.value)
  rejectModal.value = false
  await load()
}
const overLimit = computed(() => Number(approveForm.value.approved_amount_kes) > (approveTarget.value?.loanCeilingAtApplication || Infinity))
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader title="Loans" subtitle="List view of all loans">
      <button :class="BTN_OUTLINE" @click="load"><RefreshCw class="h-4 w-4" :class="{ 'animate-spin': creditStore.isLoading }" /> Refresh</button>
    </UiPageHeader>

    <div class="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <UiTabs v-model="status" :tabs="tabs" />
      <UiSearch v-model="search" placeholder="Search borrower, field or village" />
    </div>

    <UiDataTable
      :columns="columns" :rows="rows" :loading="creditStore.isLoading && !all.length"
      :default-sort="{ key: 'submittedAt', dir: 'desc' }" empty-text="No loans found."
    >
      <template #cell-farmerName="{ row }">
        <p class="whitespace-nowrap font-medium text-slate-900">{{ row.farmerName || '—' }}</p>
        <p class="whitespace-nowrap text-xs text-slate-500">{{ row.parcelId }} · {{ row.village }}<span v-if="row.areaHa"> · {{ row.areaHa }} ha</span></p>
      </template>
      <template #cell-parcelId="{ row }"><span class="whitespace-nowrap">{{ row.parcelId }}</span></template>
      <template #cell-loanProductName="{ row }">
        <p class="whitespace-nowrap">{{ row.loanProductName }}</p>
        <p class="whitespace-nowrap text-xs text-slate-500">{{ row.loanTenorMonths }} months · {{ (row.interestRateAnnual * 100).toFixed(1) }}%</p>
      </template>
      <template #cell-amount="{ row }"><span class="tabular-nums">{{ Math.round(row.amount).toLocaleString('en-KE') }}</span></template>
      <template #cell-used="{ row }">
        <div v-if="row.used != null" class="flex items-center gap-2">
          <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div class="h-full rounded-full" :class="row.used > 1 ? 'bg-red-600' : row.used > 0.9 ? 'bg-amber-500' : 'bg-brand-700'" :style="{ width: Math.min(100, row.used * 100) + '%' }" />
          </div>
          <span class="w-10 text-right text-xs tabular-nums" :class="row.used > 1 ? 'font-semibold text-red-700' : 'text-slate-600'">{{ Math.round(row.used * 100) }}%</span>
        </div>
      </template>
      <template #cell-creditScoreAtApplication="{ row }">
        <span class="inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums" :class="TONE[{ LOW: 'green', MEDIUM: 'amber', HIGH: 'red' }[bandOf(row.creditScoreAtApplication)]]">{{ row.creditScoreAtApplication?.toFixed(1) }}</span>
      </template>
      <template #cell-loanTenorMonths="{ row }"><span class="tabular-nums">{{ row.loanTenorMonths }}</span></template>
      <template #cell-submittedAt="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.submittedAt) }}</span></template>
      <template #cell-status="{ row }">
        <div class="flex items-center gap-1.5">
          <UiStatusPill :status="row.status" :label="row.status === 'REJECTED' ? 'Declined' : undefined" />
          <span v-if="row.status === 'ACTIVE' && row.openAlertCount" class="h-2 w-2 rounded-full bg-red-600" :title="`${row.openAlertCount} open alert(s)`" />
        </div>
      </template>
      <template #cell-options="{ row }"><UiRowOptions :items="optionsFor(row)" /></template>
    </UiDataTable>

    <!-- Approve -->
    <teleport to="body">
      <div v-if="approveModal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div class="w-full max-w-md space-y-4 rounded-lg bg-white p-6 shadow-xl">
          <div>
            <h3 class="text-lg font-medium text-brand-700">Approve loan</h3>
            <p class="text-sm text-slate-600">{{ approveTarget?.farmerName }} · {{ approveTarget?.parcelId }}</p>
          </div>
          <div class="grid grid-cols-2 gap-3 rounded-md bg-slate-100 p-3 text-sm">
            <div><p class="text-xs text-slate-500">Crop-based limit</p><p class="font-semibold tabular-nums text-slate-900">{{ kes(approveTarget?.loanCeilingAtApplication) }}</p></div>
            <div><p class="text-xs text-slate-500">MiwaScore</p><p class="font-semibold tabular-nums" :class="BAND_STYLE[bandOf(approveTarget?.creditScoreAtApplication)]?.text">{{ approveTarget?.creditScoreAtApplication?.toFixed(1) }} · {{ BAND_STYLE[bandOf(approveTarget?.creditScoreAtApplication)]?.label }}</p></div>
            <div><p class="text-xs text-slate-500">Expected cane value</p><p class="font-semibold tabular-nums text-slate-900">{{ kes(approveTarget?.predictedRevenueAtApplication) }}</p></div>
            <div><p class="text-xs text-slate-500">Disbursement</p><p class="font-semibold text-slate-900">4 crop-health-gated tranches</p></div>
          </div>
          <label class="block text-sm text-slate-700">Approved amount (KES)
            <input v-model="approveForm.approved_amount_kes" type="number" class="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-[15px] focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
          </label>
          <p v-if="overLimit" class="-mt-2 text-xs text-red-700">Above the crop-based limit.</p>
          <div class="grid grid-cols-2 gap-3">
            <label class="block text-sm text-slate-700">Interest rate (% p.a.)
              <input v-model="approveForm.interest_rate_annual" type="number" step="0.1" class="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-[15px] focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
            </label>
            <label class="block text-sm text-slate-700">Expected repayment
              <input v-model="approveForm.expected_repayment_date" type="date" class="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-[15px] focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
            </label>
          </div>
          <div class="flex justify-end gap-2 pt-1">
            <button :class="BTN_OUTLINE" @click="approveModal = false">Cancel</button>
            <button id="confirm-approve" :class="BTN_PRIMARY" :disabled="creditStore.isSaving" @click="confirmApprove">{{ creditStore.isSaving ? 'Approving…' : 'Approve loan' }}</button>
          </div>
        </div>
      </div>

      <!-- Decline -->
      <div v-if="rejectModal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div class="w-full max-w-md space-y-4 rounded-lg bg-white p-6 shadow-xl">
          <div>
            <h3 class="text-lg font-medium text-brand-700">Decline application</h3>
            <p class="text-sm text-slate-600">{{ rejectTarget?.farmerName }} · {{ rejectTarget?.parcelId }}</p>
          </div>
          <label class="block text-sm text-slate-700">Reason (shared with the applicant)
            <textarea v-model="rejectReason" rows="3" placeholder="e.g. Requested amount exceeds the crop-based limit" class="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-[15px] focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
          </label>
          <div class="flex justify-end gap-2">
            <button :class="BTN_OUTLINE" @click="rejectModal = false">Cancel</button>
            <button :class="BTN_DANGER" :disabled="creditStore.isSaving || !rejectReason" @click="confirmReject">{{ creditStore.isSaving ? 'Declining…' : 'Decline' }}</button>
          </div>
        </div>
      </div>
    </teleport>
  </div>
</template>
