<script setup>
// Portfolio overview — what a bank's agri-credit manager reviews first:
// exposure, portfolio at risk, crop-value cover, decisions waiting, expected recoveries, watchlist.
import { computed, onMounted, onBeforeUnmount, ref, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Chart, registerables } from 'chart.js'
import { Wallet, ShieldAlert, Sprout, Inbox, ArrowRight, Satellite, Eye, MapPin } from 'lucide-vue-next'
import { useCreditStore } from '@/stores/creditStore'
import { useAuthStore } from '@/stores/authStore'
import { kes, kesShort, fmtDate, fmtMonth, bandOf, BAND_STYLE } from '@/utils/format.js'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'

Chart.register(...registerables)

const router = useRouter()
const creditStore = useCreditStore()
const auth = useAuthStore()
const s = computed(() => creditStore.portfolioSummary)
const loading = ref(true)

const ALERT_LABEL = {
  CHS_THRESHOLD_BREACH: 'Crop health drop',
  YIELD_BELOW_REPAYMENT: 'Yield cover below covenant',
  RISK_EVENT_CRITICAL: 'Possible side-selling',
  MILESTONE_OVERDUE: 'Tranche held',
}
const TRANCHE = { PLANTING: 'Planting', ESTABLISHMENT: 'Establishment', GRAND_GROWTH: 'Grand growth', PRE_HARVEST: 'Pre-harvest' }

const bands = computed(() => {
  const b = s.value?.exposure_by_band
  if (!b) return []
  const total = (b.LOW.kes + b.MEDIUM.kes + b.HIGH.kes) || 1
  return ['LOW', 'MEDIUM', 'HIGH'].map(k => ({ key: k, ...b[k], share: b[k].kes / total * 100, ...BAND_STYLE[k] }))
})
const next90 = computed(() => (s.value?.repayment_schedule || []).slice(0, 3).reduce((a, m) => a + m.expected_kes, 0))
const coverTone = computed(() => {
  const c = s.value?.crop_cover_ratio
  return c == null ? 'text-slate-800' : c >= 2 ? 'text-green-700' : c >= 1.5 ? 'text-amber-700' : 'text-red-700'
})

const rowOptions = (loanId, parcelId) => [
  { label: 'View loan', icon: Eye, onClick: () => router.push(`/loan-${loanId}`) },
  { label: 'View field', icon: MapPin, onClick: () => router.push(`/parcel-${encodeURIComponent(parcelId)}`) },
]

const chartEl = ref(null)
let chart = null
function drawChart() {
  chart?.destroy()
  const rows = s.value?.repayment_schedule || []
  if (!chartEl.value || !rows.length) return
  chart = new Chart(chartEl.value, {
    type: 'bar',
    data: {
      labels: rows.map(r => fmtMonth(r.month)),
      datasets: [{ data: rows.map(r => r.expected_kes), backgroundColor: '#2c4b86', borderRadius: 3, maxBarThickness: 28 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 400 },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: c => `${kes(c.raw)} · ${rows[c.dataIndex].loans} loan${rows[c.dataIndex].loans === 1 ? '' : 's'}` } },
      },
      scales: {
        y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { font: { size: 11 }, callback: v => kesShort(v).replace('KES ', '') } },
        x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      },
    },
  })
}

onMounted(async () => {
  await Promise.all([creditStore.fetchPortfolioSummary(), creditStore.fetchOpenAlerts()])
  loading.value = false
  await nextTick()
  drawChart()
})
watch(s, async () => { await nextTick(); drawChart() })
onBeforeUnmount(() => chart?.destroy())
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader title="Dashboard">
      <template #subtitle>Loan portfolio summary<span v-if="s"> as of {{ fmtDate(s.as_of) }}</span></template>
      <button :class="BTN_OUTLINE" @click="router.push('/maps')">Risk maps</button>
      <button :class="BTN_PRIMARY" @click="router.push('/pipeline')">Loans <ArrowRight class="h-4 w-4" /></button>
    </UiPageHeader>

    <div v-if="loading || !s" class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div v-for="i in 4" :key="i" class="animate-pulse bg-white border border-slate-200 rounded-lg h-32" />
    </div>

    <template v-else>
      <!-- Headline KPIs -->
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div class="bg-white border border-slate-200 rounded-lg p-5">
          <div class="flex items-center justify-between">
            <p class="text-sm font-medium text-slate-500">Committed exposure</p>
            <Wallet class="w-4 h-4 text-slate-400" />
          </div>
          <p class="text-3xl font-medium text-slate-900 mt-2 tabular-nums">{{ kesShort(s.committed_kes) }}</p>
          <p class="text-xs text-slate-500 mt-1">{{ s.active_loans }} active loans · {{ kesShort(s.outstanding_kes) }} disbursed</p>
        </div>

        <div class="bg-white border rounded-lg p-5" :class="s.par_pct > 10 ? 'border-red-200' : 'border-slate-200'">
          <div class="flex items-center justify-between">
            <p class="text-sm font-medium text-slate-500">Portfolio at risk</p>
            <ShieldAlert class="w-4 h-4" :class="s.par_pct > 10 ? 'text-red-500' : 'text-slate-400'" />
          </div>
          <p class="text-3xl font-medium mt-2 tabular-nums" :class="s.par_pct > 10 ? 'text-red-700' : 'text-slate-900'">{{ s.par_pct }}%</p>
          <p class="text-xs text-slate-500 mt-1">{{ kesShort(s.par_exposure_kes) }} on {{ s.par_loans }} loans with open alerts</p>
        </div>

        <div class="bg-white border border-slate-200 rounded-lg p-5">
          <div class="flex items-center justify-between">
            <p class="text-sm font-medium text-slate-500">Crop value cover</p>
            <Sprout class="w-4 h-4 text-slate-400" />
          </div>
          <p class="text-3xl font-medium mt-2 tabular-nums" :class="coverTone">{{ s.crop_cover_ratio?.toFixed(2) }}×</p>
          <p class="text-xs text-slate-500 mt-1">Expected cane value {{ kesShort(s.crop_value_kes) }}</p>
        </div>

        <div class="bg-white border border-slate-200 rounded-lg p-5">
          <div class="flex items-center justify-between">
            <p class="text-sm font-medium text-slate-500">Awaiting decision</p>
            <Inbox class="w-4 h-4 text-slate-400" />
          </div>
          <p class="text-3xl font-medium text-slate-900 mt-2 tabular-nums">{{ s.pipeline_count }}</p>
          <p class="text-xs text-slate-500 mt-1">{{ kesShort(s.pipeline_value_kes) }} requested</p>
        </div>
      </div>

      <!-- Coverage strip -->
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-slate-50 border border-slate-200 px-5 py-3 text-sm text-slate-600">
        <span class="flex items-center gap-1.5"><Satellite class="w-4 h-4 text-slate-400" /> Last satellite pass <strong class="text-slate-800 font-semibold">{{ fmtDate(s.last_satellite_pass) }}</strong></span>
        <span><strong class="text-slate-800 font-semibold tabular-nums">{{ s.hectares_monitored.toLocaleString() }} ha</strong> under monitoring</span>
        <span><strong class="text-slate-800 font-semibold">{{ s.parcels_monitored }}</strong> fields · <strong class="text-slate-800 font-semibold">{{ s.farmers }}</strong> farmers</span>
        <span><strong class="text-slate-800 font-semibold">{{ kesShort(s.total_disbursed_kes) }}</strong> disbursed to date</span>
        <span><strong class="text-slate-800 font-semibold">{{ s.repaid_loans }}</strong> loans repaid in full</span>
      </div>

      <!-- Exposure by risk band + expected recoveries -->
      <div class="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div class="xl:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
          <h2 class="text-base font-medium text-brand-700">Exposure by Risk Band</h2>
          <p class="text-xs text-slate-500 mt-0.5">Active loans, latest MiwaScore</p>
          <div class="flex h-3 rounded-full overflow-hidden mt-5 bg-slate-100">
            <div v-for="b in bands" :key="b.key" :style="{ width: b.share + '%', background: b.hex }" />
          </div>
          <table class="w-full text-sm mt-5">
            <thead>
              <tr class="text-xs text-slate-500 border-b border-slate-100">
                <th class="text-left font-medium pb-2">Band</th>
                <th class="text-right font-medium pb-2">Loans</th>
                <th class="text-right font-medium pb-2">Exposure</th>
                <th class="text-right font-medium pb-2">Share</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="b in bands" :key="b.key" class="border-b border-slate-50 last:border-0">
                <td class="py-2.5"><span class="inline-flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-sm" :style="{ background: b.hex }" />{{ b.label }}</span></td>
                <td class="py-2.5 text-right tabular-nums text-slate-700">{{ b.count }}</td>
                <td class="py-2.5 text-right tabular-nums font-medium text-slate-900">{{ kes(b.kes) }}</td>
                <td class="py-2.5 text-right tabular-nums text-slate-500">{{ b.share.toFixed(0) }}%</td>
              </tr>
            </tbody>
          </table>
          <p class="text-xs text-slate-400 mt-3">Low ≥ 70, Medium 40 to 69, High below 40</p>
        </div>

        <div class="xl:col-span-3 bg-white border border-slate-200 rounded-lg p-5">
          <div class="flex items-start justify-between gap-4">
            <div>
              <h2 class="text-base font-medium text-brand-700">Expected Repayments</h2>
              <p class="text-xs text-slate-500 mt-0.5">Principal and interest by month, next 12 months</p>
            </div>
            <div class="text-right">
              <p class="text-xs text-slate-500">Next 90 days</p>
              <p class="text-lg font-medium text-slate-900 tabular-nums">{{ kesShort(next90) }}</p>
            </div>
          </div>
          <div class="h-56 mt-4"><canvas ref="chartEl" /></div>
        </div>
      </div>

      <!-- Watchlist -->
      <div class="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div class="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div>
            <h2 class="text-base font-medium text-brand-700">Watchlist</h2>
            <p class="text-xs text-slate-500 mt-0.5">Active loans with open alerts</p>
          </div>
          <button @click="router.push('/alerts')" class="text-sm font-medium text-brand-800 hover:underline">All alerts ({{ s.open_covenant_alerts }})</button>
        </div>
        <div v-if="!s.watchlist.length" class="p-8 text-center text-sm text-slate-500">No active loan has an open alert.</div>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-slate-100 text-xs uppercase tracking-wide text-slate-700">
              <tr>
                <th class="text-left font-semibold px-5 py-3">Borrower</th>
                <th class="text-right font-semibold px-3 py-3">Exposure</th>
                <th class="text-right font-semibold px-3 py-3">MiwaScore</th>
                <th class="text-right font-semibold px-3 py-3">Crop health, 30 days</th>
                <th class="text-left font-semibold px-3 py-3">Issue</th>
                <th class="text-left font-semibold px-3 py-3">Next tranche</th>
                <th class="text-right font-semibold px-3 py-3">Options</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="w in s.watchlist" :key="w.loan_id" class="hover:bg-slate-50">
                <td class="px-5 py-3">
                  <p class="font-medium text-slate-900">{{ w.farmer_name }}</p>
                  <p class="text-xs text-slate-500">{{ w.parcel_id }} · {{ w.village }}</p>
                </td>
                <td class="px-3 py-3 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">{{ kes(w.exposure_kes) }}</td>
                <td class="px-3 py-3 text-right">
                  <span class="text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums" :class="BAND_STYLE[bandOf(w.current_score)]?.pill">{{ w.current_score?.toFixed(1) }}</span>
                </td>
                <td class="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                  <span class="text-slate-800">{{ w.current_chs?.toFixed(0) }}</span>
                  <span v-if="w.chs_change_30d != null" class="ml-1.5 text-xs" :class="w.chs_change_30d < 0 ? 'text-red-600' : 'text-green-600'">{{ w.chs_change_30d > 0 ? '+' : '' }}{{ w.chs_change_30d.toFixed(1) }}</span>
                </td>
                <td class="px-3 py-3">
                  <p class="text-slate-800">{{ ALERT_LABEL[w.top_alert_type] || 'Alert' }}<span v-if="w.alert_count > 1" class="text-xs text-slate-500"> +{{ w.alert_count - 1 }} more</span></p>
                </td>
                <td class="px-3 py-3 text-slate-600 whitespace-nowrap">
                  <template v-if="w.next_tranche">{{ TRANCHE[w.next_tranche.name] }} · {{ kesShort(w.next_tranche.amount_kes) }}
                    <span v-if="w.next_tranche.status === 'CHS_CHECK_FAILED'" class="ml-1 text-xs font-medium text-red-600">held</span>
                  </template>
                  <template v-else>Fully disbursed</template>
                </td>
                <td class="px-3 py-3 text-right"><UiRowOptions :items="rowOptions(w.loan_id, w.parcel_id)" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Decisions waiting -->
      <div class="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div class="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div>
            <h2 class="text-base font-medium text-brand-700">Pending Applications</h2>
            <p class="text-xs text-slate-500 mt-0.5">Oldest first</p>
          </div>
          <button @click="router.push('/pipeline')" class="text-sm font-medium text-brand-800 hover:underline">Open pipeline</button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-slate-100 text-xs uppercase tracking-wide text-slate-700">
              <tr>
                <th class="text-left font-semibold px-5 py-3">Applicant</th>
                <th class="text-right font-semibold px-3 py-3">Requested</th>
                <th class="text-right font-semibold px-3 py-3">Crop-based limit</th>
                <th class="text-left font-semibold px-3 py-3 w-48">Limit used</th>
                <th class="text-right font-semibold px-3 py-3">MiwaScore</th>
                <th class="text-right font-semibold px-3 py-3">Waiting</th>
                <th class="text-right font-semibold px-3 py-3">Options</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr v-for="a in s.pipeline" :key="a.loan_id" class="hover:bg-slate-50">
                <td class="px-5 py-3">
                  <p class="font-medium text-slate-900">{{ a.farmer_name }}</p>
                  <p class="text-xs text-slate-500">{{ a.parcel_id }} · {{ a.status === 'UNDER_REVIEW' ? 'Under review' : 'Submitted' }}</p>
                </td>
                <td class="px-3 py-3 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">{{ kes(a.requested_kes) }}</td>
                <td class="px-3 py-3 text-right tabular-nums text-slate-600 whitespace-nowrap">{{ kes(a.ceiling_kes) }}</td>
                <td class="px-3 py-3">
                  <div class="flex items-center gap-2">
                    <div class="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div class="h-full rounded-full" :class="a.requested_kes / a.ceiling_kes > 0.9 ? 'bg-amber-500' : 'bg-teal-600'" :style="{ width: Math.min(100, a.requested_kes / a.ceiling_kes * 100) + '%' }" />
                    </div>
                    <span class="text-xs tabular-nums text-slate-600 w-9 text-right">{{ Math.round(a.requested_kes / a.ceiling_kes * 100) }}%</span>
                  </div>
                </td>
                <td class="px-3 py-3 text-right">
                  <span class="text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums" :class="BAND_STYLE[bandOf(a.score)]?.pill">{{ a.score?.toFixed(1) }}</span>
                </td>
                <td class="px-3 py-3 text-right tabular-nums text-slate-600 whitespace-nowrap">{{ a.days_waiting }} day{{ a.days_waiting === 1 ? '' : 's' }}</td>
                <td class="px-3 py-3 text-right"><UiRowOptions :items="rowOptions(a.loan_id, a.parcel_id)" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>
