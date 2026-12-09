<script setup>
// One loan, viewed as a record: header card, tabs on the left, the financed field on a map at the right.
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, CheckCircle2, XCircle, BadgeCheck } from 'lucide-vue-next'
import { Chart, registerables } from 'chart.js'
import { useCreditStore } from '@/stores/creditStore'
import { creditService } from '@/services/creditService'
import { farmerService } from '@/services/farmerService'
import { kes, kesShort, fmtDate, bandOf, BAND_STYLE } from '@/utils/format.js'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSectionCard from '@/components/ui/UiSectionCard.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import ParcelMiniMap from '@/components/ui/ParcelMiniMap.vue'
import { BTN_PRIMARY, BTN_OUTLINE, BTN_DANGER } from '@/components/ui/styles.js'

Chart.register(...registerables)

const route = useRoute()
const router = useRouter()
const creditStore = useCreditStore()

const loan = computed(() => creditStore.selectedLoan)
const alerts = computed(() => creditStore.loanAlerts)
const farmer = ref(null)
const history = ref([])
const tab = ref(route.query.tab || 'loan')

const tabs = computed(() => [
  { label: 'Loan', value: 'loan' },
  { label: 'Disbursements', value: 'tranches', count: loan.value?.milestones?.length },
  { label: 'Crop health', value: 'health' },
  { label: 'Alerts', value: 'alerts', count: alerts.value.filter(a => !a.resolved).length || null },
  { label: 'Borrower', value: 'borrower' },
])

const amount = computed(() => loan.value?.approvedAmountKes ?? loan.value?.requestedAmountKes)
const totalDue = computed(() => (amount.value ? amount.value * (1 + (loan.value.interestRateAnnual ?? 0.14) * (loan.value.loanTenorMonths / 12)) : null))
const caneValue = computed(() => loan.value?.currentCropValueKes ?? loan.value?.predictedRevenueAtApplication)
const cover = computed(() => (totalDue.value && caneValue.value ? caneValue.value / totalDue.value : null))
const used = computed(() => (loan.value?.loanCeilingAtApplication ? amount.value / loan.value.loanCeilingAtApplication : null))
const isOpen = computed(() => ['SUBMITTED', 'UNDER_REVIEW'].includes(loan.value?.status))

const TRANCHE = { PLANTING: 'Planting', ESTABLISHMENT: 'Establishment', GRAND_GROWTH: 'Grand growth', PRE_HARVEST: 'Pre-harvest' }
const TRANCHE_STATUS = { PENDING: 'Pending', CHS_CHECK_PASSED: 'Gate passed', CHS_CHECK_FAILED: 'Held — below gate', DISBURSED: 'Disbursed', SKIPPED: 'Skipped' }
const ALERT = {
  CHS_THRESHOLD_BREACH:  { label: 'Crop health drop', tone: 'red' },
  YIELD_BELOW_REPAYMENT: { label: 'Yield cover',      tone: 'red' },
  RISK_EVENT_CRITICAL:   { label: 'Side-selling risk', tone: 'red' },
  MILESTONE_OVERDUE:     { label: 'Tranche held',     tone: 'amber' },
}

// ── crop health chart ────────────────────────────────────────────────────────
const canvas = ref(null)
let chart = null
function drawChart() {
  chart?.destroy()
  if (!canvas.value || history.value.length < 2) return
  const h = history.value.slice().reverse()
  chart = new Chart(canvas.value, {
    type: 'line',
    data: {
      labels: h.map(x => fmtDate(x.dateCreated)),
      datasets: [
        { label: 'Crop health (CHS)', data: h.map(x => x.cropHealthScore), borderColor: '#15803d', backgroundColor: 'rgba(21,128,61,0.07)', fill: true, tension: 0.35, pointRadius: 2 },
        { label: 'MiwaScore', data: h.map(x => x.compositeScore), borderColor: '#1d4ed8', borderDash: [5, 4], tension: 0.35, pointRadius: 0 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 12 } } } },
      scales: { y: { min: 0, max: 100, grid: { color: '#f1f5f9' } }, x: { grid: { display: false }, ticks: { maxTicksLimit: 6, font: { size: 11 } } } },
    },
  })
}
watch(tab, async t => { if (t === 'health') { await nextTick(); drawChart() } })

async function load() {
  await creditStore.fetchLoanDetail(route.params.loanId)
  if (!loan.value) return
  const [h, f] = await Promise.allSettled([
    creditService.getParcelScoreHistory(loan.value.parcelId, 12),
    loan.value.farmerId ? farmerService.getFarmer(loan.value.farmerId) : Promise.resolve(null),
  ])
  history.value = h.status === 'fulfilled' ? h.value : []
  farmer.value = f.status === 'fulfilled' ? f.value : null
  if (tab.value === 'health') { await nextTick(); drawChart() }
}
onMounted(load)
onBeforeUnmount(() => chart?.destroy())

// ── decision ─────────────────────────────────────────────────────────────────
const approving = ref(false), declining = ref(false)
const approveAmount = ref(0), declineReason = ref('')
function openApprove() { approveAmount.value = loan.value.requestedAmountKes; approving.value = true }
async function confirmApprove() {
  await creditStore.approveLoan(loan.value.id, { approved_amount_kes: Number(approveAmount.value), interest_rate_annual: loan.value.interestRateAnnual, expected_repayment_date: loan.value.expectedRepaymentDate })
  approving.value = false; await load()
}
async function confirmDecline() {
  await creditStore.rejectLoan(loan.value.id, declineReason.value)
  declining.value = false; await load()
}
</script>

<template>
  <div class="space-y-4">
    <div v-if="creditStore.isLoading && !loan" class="h-16 animate-pulse rounded-lg bg-white" />

    <template v-else-if="loan">
      <UiPageHeader>
        <template #title>{{ loan.parcelId }} Loan Details</template>
        <template #subtitle>{{ loan.farmerName }} · {{ loan.loanProductName }} · applied {{ fmtDate(loan.submittedAt) }}</template>
        <UiStatusPill :status="loan.status" :label="loan.status === 'REJECTED' ? 'Declined' : undefined" class="mr-1" />
        <button :class="BTN_OUTLINE" @click="router.push('/pipeline')"><ArrowLeft class="h-4 w-4" /> Loans</button>
        <button :class="BTN_OUTLINE" @click="router.push(`/verify-${encodeURIComponent(loan.parcelId)}`)"><BadgeCheck class="h-4 w-4" /> Verification</button>
        <template v-if="isOpen">
          <button :class="BTN_OUTLINE" class="!text-red-700" @click="declining = true"><XCircle class="h-4 w-4" /> Decline</button>
          <button :class="BTN_PRIMARY" @click="openApprove"><CheckCircle2 class="h-4 w-4" /> Approve</button>
        </template>
      </UiPageHeader>

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.72fr)]">
        <!-- Record -->
        <div class="min-w-0 space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <UiTabs v-model="tab" :tabs="tabs" />

          <!-- Loan -->
          <template v-if="tab === 'loan'">
            <UiSectionCard title="Loan details">
              <div class="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                <UiReadField label="Borrower" :value="loan.farmerName" />
                <UiReadField label="Field" :value="loan.parcelId" />
                <UiReadField label="Village" :value="loan.village" />
                <UiReadField label="Product" :value="loan.loanProductName" />
                <UiReadField label="Requested amount" :value="kes(loan.requestedAmountKes)" />
                <UiReadField label="Approved amount" :value="loan.approvedAmountKes ? kes(loan.approvedAmountKes) : null" />
                <UiReadField label="Interest rate" :value="loan.interestRateAnnual ? (loan.interestRateAnnual * 100).toFixed(1) + '% p.a.' : null" />
                <UiReadField label="Tenure (months)" :value="loan.loanTenorMonths" />
                <UiReadField label="Repayment method" value="Miller check-off at harvest" />
                <UiReadField label="Date applied" :value="fmtDate(loan.submittedAt)" />
                <UiReadField label="Date approved" :value="loan.approvedAt ? fmtDate(loan.approvedAt) : null" />
                <UiReadField label="Expected repayment" :value="fmtDate(loan.expectedRepaymentDate)" />
              </div>
              <p v-if="loan.rejectionReason" class="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">Declined: {{ loan.rejectionReason }}</p>
            </UiSectionCard>

            <UiSectionCard title="Credit position">
              <div class="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                <UiReadField label="Crop-based limit" :value="kes(loan.loanCeilingAtApplication)" />
                <UiReadField label="Limit used">
                  <span :class="used > 1 ? 'font-semibold text-red-700' : ''">{{ used != null ? Math.round(used * 100) + '%' : 'N/A' }}</span>
                </UiReadField>
                <UiReadField label="MiwaScore (at application → now)">
                  <span :class="BAND_STYLE[bandOf(loan.currentScore ?? loan.creditScoreAtApplication)]?.text" class="font-semibold">
                    {{ loan.creditScoreAtApplication?.toFixed(1) }} → {{ (loan.currentScore ?? loan.creditScoreAtApplication)?.toFixed(1) }}
                  </span>
                </UiReadField>
                <UiReadField label="Expected cane value" :value="kes(caneValue)" />
                <UiReadField label="Principal + interest due" :value="kes(totalDue)" />
                <UiReadField label="Repayment cover">
                  <span class="font-semibold" :class="cover == null ? '' : cover >= 1.8 ? 'text-green-700' : 'text-red-700'">{{ cover != null ? cover.toFixed(2) + '× (policy ≥ 1.8×)' : 'N/A' }}</span>
                </UiReadField>
                <UiReadField label="Crop health now">
                  {{ loan.currentChs?.toFixed(0) ?? 'N/A' }}
                  <span v-if="loan.chsChange30d != null" class="ml-1 text-sm" :class="loan.chsChange30d < 0 ? 'text-red-700' : 'text-green-700'">({{ loan.chsChange30d > 0 ? '+' : '' }}{{ loan.chsChange30d.toFixed(1) }} in 30 days)</span>
                </UiReadField>
                <UiReadField label="Disbursed to date" :value="kes(loan.disbursedKes || 0)" />
                <UiReadField label="Expected harvest" :value="fmtDate(loan.expectedHarvestDate)" />
              </div>
            </UiSectionCard>
          </template>

          <!-- Disbursements -->
          <UiSectionCard v-else-if="tab === 'tranches'" title="Disbursement tranches">
            <p class="mb-3 text-sm text-slate-600">A tranche is released when crop health at that stage meets the gate.</p>
            <div class="overflow-x-auto rounded-lg border border-slate-200">
              <table class="w-full text-sm">
                <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                  <tr>
                    <th class="px-4 py-3 text-left">Tranche</th><th class="px-4 py-3 text-left">Due</th>
                    <th class="px-4 py-3 text-right">CHS gate</th><th class="px-4 py-3 text-right">CHS at check</th>
                    <th class="px-4 py-3 text-right">Amount (KES)</th><th class="px-4 py-3 text-left">Released</th><th class="px-4 py-3 text-left">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="m in loan.milestones" :key="m.id" class="border-t border-slate-100 text-slate-700">
                    <td class="px-4 py-3 font-medium text-slate-900">{{ TRANCHE[m.milestoneName] }} <span class="text-xs font-normal text-slate-500">· month {{ m.growthMonth }}</span></td>
                    <td class="whitespace-nowrap px-4 py-3 tabular-nums">{{ fmtDate(m.plannedDate) }}</td>
                    <td class="px-4 py-3 text-right tabular-nums">{{ m.minChsRequired }}</td>
                    <td class="px-4 py-3 text-right tabular-nums" :class="m.chsAtCheck != null && m.chsAtCheck < m.minChsRequired ? 'font-semibold text-red-700' : ''">{{ m.chsAtCheck ?? '—' }}</td>
                    <td class="px-4 py-3 text-right tabular-nums">{{ Math.round(m.plannedAmountKes).toLocaleString('en-KE') }}</td>
                    <td class="whitespace-nowrap px-4 py-3 tabular-nums">{{ m.disbursedAt ? fmtDate(m.disbursedAt) : '—' }}</td>
                    <td class="px-4 py-3"><UiStatusPill :status="m.status" :label="TRANCHE_STATUS[m.status]" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UiSectionCard>

          <!-- Crop health -->
          <UiSectionCard v-else-if="tab === 'health'" title="Crop health over the loan">
            <template #actions>
              <button :class="BTN_OUTLINE" @click="router.push(`/parcel-${encodeURIComponent(loan.parcelId)}`)">Field track record</button>
            </template>
            <div v-if="history.length >= 2" class="h-72"><canvas ref="canvas" /></div>
            <p v-else class="py-10 text-center text-sm text-slate-500">Not enough satellite passes yet.</p>
            <p class="mt-3 text-xs text-slate-500">One point per satellite pass (about every 10 days).</p>
          </UiSectionCard>

          <!-- Alerts -->
          <UiSectionCard v-else-if="tab === 'alerts'" title="Covenant alerts">
            <p v-if="!alerts.length" class="py-8 text-center text-sm text-slate-500">No alerts on this loan.</p>
            <ul v-else class="divide-y divide-slate-100">
              <li v-for="a in alerts" :key="a.id" class="flex gap-4 py-3">
                <div class="w-28 shrink-0 text-sm tabular-nums text-slate-500">{{ fmtDate(a.dateCreated) }}</div>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <UiStatusPill :tone="ALERT[a.alertType]?.tone" :label="ALERT[a.alertType]?.label || a.alertType" />
                    <UiStatusPill :status="a.resolved ? 'RESOLVED' : 'OPEN'" />
                  </div>
                  <p class="mt-1.5 text-sm text-slate-700">{{ a.message }}</p>
                </div>
              </li>
            </ul>
          </UiSectionCard>

          <!-- Borrower -->
          <UiSectionCard v-else-if="tab === 'borrower'" title="Borrower details">
            <template #actions>
              <button v-if="loan.farmerId" :class="BTN_OUTLINE" @click="router.push(`/farmer-${loan.farmerId}`)">Open profile</button>
            </template>
            <div class="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              <UiReadField label="Full name" :value="farmer?.fullName ?? loan.farmerName" />
              <UiReadField label="Farmer No" :value="farmer?.farmerCode ?? loan.farmerCode" />
              <UiReadField label="ID number" :value="farmer?.nationalId" />
              <UiReadField label="Phone number" :value="farmer?.phoneNumber ?? loan.farmerPhone" />
              <UiReadField label="M-Pesa number" :value="farmer?.mpesaNumber" />
              <UiReadField label="KRA PIN" :value="farmer?.kraPin" />
              <UiReadField label="County" :value="farmer?.county" />
              <UiReadField label="Sub-county" :value="farmer?.subCounty" />
              <UiReadField label="Village" :value="farmer?.village" />
              <UiReadField label="Fields registered" :value="farmer?.featureCount" />
              <UiReadField label="Past deliveries" :value="farmer?.totalHarvests" />
              <UiReadField label="Cane delivered (t)" :value="farmer?.totalYieldTonnes" />
            </div>
          </UiSectionCard>
        </div>

        <!-- Field map -->
        <div class="xl:sticky xl:top-[76px] xl:h-[calc(100vh-110px)]">
          <ParcelMiniMap :parcel-code="loan.parcelId" />
        </div>
      </div>
    </template>

    <p v-else class="rounded-lg border border-slate-200 bg-white p-10 text-center text-slate-500">Loan not found.</p>

    <!-- Decision dialogs -->
    <teleport to="body">
      <div v-if="approving" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div class="w-full max-w-sm space-y-4 rounded-lg bg-white p-6 shadow-xl">
          <h3 class="text-lg font-medium text-brand-700">Approve loan</h3>
          <p class="text-sm text-slate-600">Crop-based limit {{ kes(loan?.loanCeilingAtApplication) }} · MiwaScore {{ loan?.creditScoreAtApplication?.toFixed(1) }}</p>
          <label class="block text-sm text-slate-700">Approved amount (KES)
            <input v-model="approveAmount" type="number" class="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
          </label>
          <div class="flex justify-end gap-2">
            <button :class="BTN_OUTLINE" @click="approving = false">Cancel</button>
            <button :class="BTN_PRIMARY" :disabled="creditStore.isSaving" @click="confirmApprove">Approve loan</button>
          </div>
        </div>
      </div>
      <div v-if="declining" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div class="w-full max-w-sm space-y-4 rounded-lg bg-white p-6 shadow-xl">
          <h3 class="text-lg font-medium text-brand-700">Decline application</h3>
          <label class="block text-sm text-slate-700">Reason (shared with the applicant)
            <textarea v-model="declineReason" rows="3" class="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
          </label>
          <div class="flex justify-end gap-2">
            <button :class="BTN_OUTLINE" @click="declining = false">Cancel</button>
            <button :class="BTN_DANGER" :disabled="!declineReason || creditStore.isSaving" @click="confirmDecline">Decline</button>
          </div>
        </div>
      </div>
    </teleport>
  </div>
</template>
