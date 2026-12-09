<script setup>
// Field verification for one field, in four steps: Verify, Track record, Size and monitor, Recover.
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Chart, registerables } from 'chart.js'
import { ArrowLeft, ArrowRight, Check, AlertTriangle, X, FileText, Eye } from 'lucide-vue-next'
import { creditService } from '@/services/creditService'
import { farmerService } from '@/services/farmerService'
import { kes, fmtDate, fmtMonth } from '@/utils/format.js'
import ParcelCreditPanel from '@/components/credit/ParcelCreditPanel.vue'
import ApplyLoanModal from '@/components/farmers/ApplyLoanModal.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiSectionCard from '@/components/ui/UiSectionCard.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import ParcelMiniMap from '@/components/ui/ParcelMiniMap.vue'
import FieldHealthMap from '@/components/map/FieldHealthMap.vue'
import HealthTrendCard from '@/components/credit/HealthTrendCard.vue'
import { toMonthly } from '@/utils/monthly.js'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'

Chart.register(...registerables)

const props = defineProps({ parcelId: { type: String, required: true } })
const router = useRouter()

const v = ref(null)
const loading = ref(true)
const error = ref('')
const step = ref(0)
const applying = ref(null)
const health = ref(null), hIdx = ref(0), hMode = ref('health')
const hMonths = computed(() => toMonthly(health.value?.passes || []))
async function loadHealth() {
  try {
    health.value = await creditService.getFieldHealth(props.parcelId)
    hIdx.value = Math.max(0, toMonthly(health.value.passes).length - 1)
  } catch { health.value = null }
}

const STEPS = [
  { key: 'verify',  title: 'Verify',           text: 'Cane, acreage and crop age' },
  { key: 'track',   title: 'Track record',     text: 'Past harvests vs weighbridge' },
  { key: 'size',    title: 'Size and monitor', text: 'Loan limit and alerts' },
  { key: 'recover', title: 'Recover',          text: 'Harvest timing and check-off' },
  { key: 'result',  title: 'Result',           text: 'Summary' },
]
const STATUS = {
  PASS:   { label: 'Passed',       tone: 'green', circle: 'bg-green-600 border-green-600 text-white' },
  REVIEW: { label: 'Review',       tone: 'amber', circle: 'bg-amber-500 border-amber-500 text-white' },
  FAIL:   { label: 'Failed',       tone: 'red',   circle: 'bg-red-600 border-red-600 text-white' },
}
const RESULT = {
  VERIFIED: { label: 'Verified', tone: 'green' },
  VERIFIED_WITH_FLAGS: { label: 'Verified with flags', tone: 'amber' },
  NOT_VERIFIED: { label: 'Not verified', tone: 'red' },
}
const AREA = { MATCH: { label: 'Matches', tone: 'green' }, OVERSTATED: { label: 'Overstated', tone: 'amber' }, UNDERSTATED: { label: 'Understated', tone: 'amber' } }
const BAND = { LOW: 'Low risk', MEDIUM: 'Medium risk', HIGH: 'High risk' }

const cur = computed(() => STEPS[step.value].key)
const stepStatus = k => v.value?.steps?.[k]?.status
const summary = computed(() => v.value && [
  { n: 1, key: 'verify', title: 'Verify', finding: v.value.verify.cane_detected ? `Cane present on ${v.value.verify.mapped_area_ha} ha, ${v.value.verify.crop_age_months} months old` : 'Cane not confirmed' },
  { n: 2, key: 'track', title: 'Track record', finding: `${v.value.track?.summary?.cycles_observed ?? 0} past harvests, ${v.value.track?.summary?.delivery_match_rate ?? 0}% delivered to the mill` },
  { n: 3, key: 'size', title: 'Size and monitor', finding: `Loan limit ${kes(v.value.size.loan_limit_kes)} (${BAND[v.value.size.risk_band]})` },
  { n: 4, key: 'recover', title: 'Recover', finding: `Harvest ${fmtDate(v.value.recover.harvest_window_start)} to ${fmtDate(v.value.recover.harvest_window_end)}` },
])

// ── NDRE chart (step 1) ──────────────────────────────────────────────────────
const ndreEl = ref(null)
let chart = null
function drawNdre() {
  chart?.destroy()
  if (!ndreEl.value || !v.value) return
  const s = v.value.verify.ndre_series
  const start = v.value.verify.detected_start_date
  const near = d => s.reduce((b, x, i) => Math.abs(new Date(x.date) - new Date(d)) < Math.abs(new Date(s[b].date) - new Date(d)) ? i : b, 0)
  const cutIdx = new Set([...v.value.verify.harvests_detected, start].map(near))
  chart = new Chart(ndreEl.value, {
    type: 'line',
    data: {
      labels: s.map(x => x.date),
      datasets: [
        { label: 'NDRE', data: s.map(x => x.ndre), borderColor: '#15803d', backgroundColor: 'rgba(21,128,61,0.08)', fill: true, tension: 0.3,
          pointRadius: s.map((x, i) => (cutIdx.has(i) ? 6 : 0)),
          pointStyle: s.map((x, i) => (cutIdx.has(i) ? 'triangle' : 'circle')),
          pointBackgroundColor: '#b91c1c', pointBorderWidth: 0 },
        { label: 'Expected for crop age', data: s.map(x => x.expected), borderColor: '#94a3b8', borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5, tension: 0.3 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { title: i => fmtDate(s[i[0].dataIndex].date), label: c => c.datasetIndex ? `Expected ${c.raw}` : `NDRE ${c.raw}${cutIdx.has(c.dataIndex) ? ' · cut detected' : ''}` } },
      },
      scales: {
        y: { min: 0, max: 0.6, grid: { color: '#f1f5f9' }, ticks: { stepSize: 0.1, font: { size: 11 } } },
        x: { grid: { display: false }, ticks: { font: { size: 11 }, maxTicksLimit: 7, callback: (val, i) => fmtMonth(s[i].date) } },
      },
    },
  })
}
watch([cur, v], async () => { if (cur.value === 'verify') { await nextTick(); drawNdre() } })

async function load() {
  loading.value = true
  error.value = ''
  try { v.value = await creditService.getFieldVerification(props.parcelId) } catch (e) { error.value = e.message }
  loadHealth()
  loading.value = false
  await nextTick(); drawNdre()
}
watch(() => props.parcelId, () => { step.value = 0; load() })
onMounted(load)
onBeforeUnmount(() => chart?.destroy())

async function startLoan() {
  const [parcel, score] = await Promise.all([farmerService.getParcel(props.parcelId), farmerService.getParcelLatestScore(props.parcelId)])
  applying.value = { parcel, score }
}
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader>
      <template #title>{{ parcelId }} Field Verification</template>
      <template #subtitle>
        <template v-if="v">{{ v.farmer_name || 'Unassigned field' }} · {{ v.village }} · satellite check {{ fmtDate(v.checked_at) }}</template>
      </template>
      <UiStatusPill v-if="v" :tone="RESULT[v.result].tone" :label="RESULT[v.result].label" class="mr-1" />
      <button :class="BTN_OUTLINE" @click="router.push('/verify')"><ArrowLeft class="h-4 w-4" /> Field Verification</button>
    </UiPageHeader>

    <div v-if="loading" class="h-24 animate-pulse rounded-lg bg-white" />
    <p v-else-if="error" class="rounded-lg border border-slate-200 bg-white p-10 text-center text-slate-500">{{ error }}</p>

    <template v-else-if="v">
      <!-- Stepper -->
      <div class="rounded-lg border border-slate-200 bg-white px-4 py-4">
        <ol class="flex items-start">
          <li v-for="(s, i) in STEPS" :key="s.key" class="flex flex-1 items-start">
            <button class="flex min-w-0 flex-col items-center gap-1.5 px-1 text-center" @click="step = i">
              <span
                class="grid h-10 w-10 place-items-center rounded-full border-2 text-sm font-medium transition"
                :class="[
                  s.key === 'result' ? 'border-brand-700 bg-white text-brand-700' : (STATUS[stepStatus(s.key)]?.circle ?? 'border-slate-300 bg-white text-slate-500'),
                  step === i ? 'ring-4 ring-brand-100' : '',
                ]"
              >
                <template v-if="s.key === 'result'">{{ i + 1 }}</template>
                <Check v-else-if="stepStatus(s.key) === 'PASS'" class="h-5 w-5" />
                <AlertTriangle v-else-if="stepStatus(s.key) === 'REVIEW'" class="h-4 w-4" />
                <X v-else class="h-5 w-5" />
              </span>
              <span class="text-sm" :class="step === i ? 'font-medium text-brand-700' : 'text-slate-700'">{{ i + 1 }}. {{ s.title }}</span>
              <span class="hidden text-xs text-slate-500 md:block">{{ s.text }}</span>
            </button>
            <span v-if="i < STEPS.length - 1" class="mt-5 h-0.5 flex-1 bg-slate-200" />
          </li>
        </ol>
      </div>

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.72fr)]">
        <div class="min-w-0 space-y-4">
          <!-- Step status banner -->
          <div v-if="cur !== 'result'" class="flex flex-wrap items-start gap-3 rounded-lg border bg-white px-4 py-3"
            :class="{ PASS: 'border-green-300', REVIEW: 'border-amber-300', FAIL: 'border-red-300' }[stepStatus(cur)]">
            <UiStatusPill :tone="STATUS[stepStatus(cur)].tone" :label="STATUS[stepStatus(cur)].label" />
            <div class="min-w-0 flex-1 text-sm">
              <p v-if="!v.steps[cur].flags.length" class="text-slate-700">No issues found in this step.</p>
              <ul v-else class="list-disc space-y-0.5 pl-4 text-slate-700">
                <li v-for="f in v.steps[cur].flags" :key="f">{{ f }}</li>
              </ul>
            </div>
          </div>

          <!-- 1 · Verify -->
          <template v-if="cur === 'verify'">
            <UiSectionCard title="Is the cane there?">
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <UiReadField label="Cane detected">
                  <span class="font-medium" :class="v.verify.cane_detected ? 'text-green-700' : 'text-red-700'">{{ v.verify.cane_detected ? 'Yes' : 'No' }}</span>
                </UiReadField>
                <UiReadField label="Red-edge index (NDRE)" :value="`${v.verify.ndre_now.toFixed(2)} (min ${v.verify.ndre_expected_min.toFixed(2)})`" />
                <UiReadField label="Canopy cover" :value="`${v.verify.canopy_cover_pct}% of field`" />
                <UiReadField label="Satellite pass" :value="fmtDate(v.checked_at)" />
              </div>
            </UiSectionCard>

            <UiSectionCard title="Real acreage">
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <UiReadField label="Mapped from satellite (ha)" :value="v.verify.mapped_area_ha" />
                <UiReadField label="Declared by farmer (ha)" :value="v.verify.declared_area_ha" />
                <UiReadField label="Difference">
                  <span class="mr-2 tabular-nums">{{ v.verify.area_diff_pct > 0 ? '+' : '' }}{{ v.verify.area_diff_pct }}%</span>
                  <UiStatusPill :tone="AREA[v.verify.area_status].tone" :label="AREA[v.verify.area_status].label" />
                </UiReadField>
              </div>
            </UiSectionCard>

            <UiSectionCard title="Crop age">
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <UiReadField label="Planting or last cut (satellite)" :value="fmtDate(v.verify.detected_start_date)" />
                <UiReadField label="Declared by farmer" :value="fmtDate(v.verify.declared_start_date)" />
                <UiReadField label="Difference (days)" :value="v.verify.start_diff_days" />
                <UiReadField label="Crop age (months)" :value="v.verify.crop_age_months" />
                <UiReadField label="Crop cycle" :value="v.verify.crop_cycle" />
                <UiReadField label="Variety (declared)" :value="v.verify.variety" />
              </div>
            </UiSectionCard>

            <UiSectionCard title="Crop vigour (NDRE), last 18 months">
              <div class="h-56"><canvas ref="ndreEl" /></div>
              <div class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
                <span class="flex items-center gap-1.5"><span class="h-0.5 w-4 bg-green-700" />NDRE, one reading every 10 days</span>
                <span class="flex items-center gap-1.5"><span class="h-0 w-0 border-x-[5px] border-b-[8px] border-x-transparent border-b-red-700" />Harvest or cut detected</span>
                <span class="flex items-center gap-1.5"><span class="h-0 w-4 border-t border-dashed border-slate-400" />Expected for crop age</span>
              </div>
            </UiSectionCard>
          </template>

          <!-- 2 · Track record -->
          <ParcelCreditPanel v-else-if="cur === 'track'" :parcel-code="parcelId" section="track" />

          <!-- 3 · Size and monitor -->
          <template v-else-if="cur === 'size'">
            <HealthTrendCard v-if="health" v-model="hIdx" v-model:mode="hMode" :months="hMonths" :harvests="health.harvests" title="Crop health (CVI and NDRE)" />
            <UiSectionCard title="Loan limit">
              <div class="overflow-hidden rounded-lg border border-slate-200">
                <table class="w-full text-sm">
                  <tbody class="divide-y divide-slate-100">
                    <tr><td class="px-4 py-2.5 text-slate-600">Verified area</td><td class="px-4 py-2.5 text-right tabular-nums">{{ v.size.verified_area_ha }} ha</td></tr>
                    <tr><td class="px-4 py-2.5 text-slate-600">× Forecast yield</td><td class="px-4 py-2.5 text-right tabular-nums">{{ v.size.forecast_yield_t_ha }} t/ha</td></tr>
                    <tr class="bg-slate-50"><td class="px-4 py-2.5 text-slate-800">= Forecast cane</td><td class="px-4 py-2.5 text-right font-medium tabular-nums">{{ v.size.forecast_tonnes }} t</td></tr>
                    <tr><td class="px-4 py-2.5 text-slate-600">× Cane price</td><td class="px-4 py-2.5 text-right tabular-nums">KES {{ v.size.cane_price_kes_per_t.toLocaleString('en-KE') }} per t</td></tr>
                    <tr class="bg-slate-50"><td class="px-4 py-2.5 text-slate-800">= Expected cane value</td><td class="px-4 py-2.5 text-right font-medium tabular-nums">{{ kes(v.size.expected_value_kes) }}</td></tr>
                    <tr><td class="px-4 py-2.5 text-slate-600">× Advance rate ({{ BAND[v.size.risk_band] }}, MiwaScore {{ v.size.miwascore.toFixed(1) }})</td><td class="px-4 py-2.5 text-right tabular-nums">{{ Math.round(v.size.advance_rate * 100) }}%</td></tr>
                    <tr class="bg-brand-50"><td class="px-4 py-3 font-medium text-brand-700">= Loan limit</td><td class="px-4 py-3 text-right text-base font-medium tabular-nums text-brand-700">{{ kes(v.size.loan_limit_kes) }}</td></tr>
                  </tbody>
                </table>
              </div>
              <p class="mt-2 text-xs text-slate-500">Yield forecast confidence {{ Math.round(v.size.confidence * 100) }}%. Advance rates: low risk 50%, medium 35%, high 20%.</p>
            </UiSectionCard>

            <UiSectionCard title="Monitoring after disbursement">
              <p class="mb-3 text-sm text-slate-600">Checked on every satellite pass. The bank is alerted when a rule is triggered.</p>
              <div class="overflow-x-auto rounded-lg border border-slate-200">
                <table class="w-full text-sm">
                  <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                    <tr><th class="px-4 py-3 text-left">Alert</th><th class="px-4 py-3 text-left">Rule</th><th class="px-4 py-3 text-left">Now</th><th class="px-4 py-3 text-left">Status</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="m in v.size.monitors" :key="m.key" class="border-t border-slate-100 text-slate-700">
                      <td class="whitespace-nowrap px-4 py-3 font-medium text-slate-900">{{ m.label }}</td>
                      <td class="px-4 py-3 text-slate-600">{{ m.rule }}</td>
                      <td class="whitespace-nowrap px-4 py-3">{{ m.reading }}</td>
                      <td class="px-4 py-3"><UiStatusPill :tone="m.status === 'OK' ? 'green' : 'red'" :label="m.status === 'OK' ? 'OK' : 'Alert'" /></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </UiSectionCard>

            <UiSectionCard title="Disbursement tranches">
              <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div v-for="t in v.size.tranches" :key="t.name" class="rounded-md bg-slate-100 px-3 py-2.5 text-sm">
                  <p class="font-medium text-slate-800">{{ t.name }}</p>
                  <p class="text-slate-600">{{ t.share }}% · month {{ t.month }}</p>
                  <p class="text-xs text-slate-500">Released if crop health ≥ {{ t.gate }}</p>
                  <p class="mt-1 text-xs tabular-nums text-slate-700">{{ kes(v.size.loan_limit_kes * t.share / 100) }}</p>
                </div>
              </div>
            </UiSectionCard>
          </template>

          <!-- 4 · Recover -->
          <template v-else-if="cur === 'recover'">
            <UiSectionCard title="Harvest timing">
              <div class="mb-4">
                <div class="mb-1 flex justify-between text-sm text-slate-600">
                  <span>Crop age {{ v.recover.crop_age_months }} of {{ v.recover.maturity_months }} months</span>
                  <span class="tabular-nums">{{ v.recover.maturity_pct }}%</span>
                </div>
                <div class="h-2.5 overflow-hidden rounded-full bg-slate-100"><div class="h-full rounded-full bg-brand-500" :style="{ width: v.recover.maturity_pct + '%' }" /></div>
              </div>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <UiReadField label="Expected harvest" :value="fmtDate(v.recover.expected_harvest_date)" />
                <UiReadField label="Harvest window from" :value="fmtDate(v.recover.harvest_window_start)" />
                <UiReadField label="Harvest window to" :value="fmtDate(v.recover.harvest_window_end)" />
              </div>
            </UiSectionCard>

            <UiSectionCard title="Miller check-off">
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <UiReadField label="Mill" :value="v.recover.mill" />
                <UiReadField label="Outgrower account" :value="v.recover.outgrower_account" />
                <UiReadField label="Amount due at harvest" :value="v.recover.amount_due_kes ? kes(v.recover.amount_due_kes) : 'No loan yet'" />
                <UiReadField label="Cane value cover">
                  <span v-if="v.recover.checkoff_cover != null" class="font-medium" :class="v.recover.checkoff_cover >= 1.8 ? 'text-green-700' : 'text-red-700'">{{ v.recover.checkoff_cover }}×</span>
                  <span v-else>N/A</span>
                </UiReadField>
                <UiReadField label="Last delivery" :value="v.recover.last_delivery_date ? fmtDate(v.recover.last_delivery_date) : null" />
                <UiReadField label="Last delivery (t)" :value="v.recover.last_delivery_tonnes" />
              </div>
            </UiSectionCard>

            <UiSectionCard title="Side-selling watch">
              <p class="text-sm text-slate-700">{{ v.recover.rule }}</p>
              <p class="mt-3 text-sm">
                Past harvests without a matching delivery:
                <span class="font-medium" :class="v.recover.side_selling_flags ? 'text-red-700' : 'text-green-700'">{{ v.recover.side_selling_flags }}</span>
              </p>
            </UiSectionCard>
          </template>

          <!-- Result -->
          <template v-else>
            <UiSectionCard title="Verification result">
              <template #actions>
                <UiStatusPill :tone="RESULT[v.result].tone" :label="RESULT[v.result].label" />
              </template>
              <div class="overflow-hidden rounded-lg border border-slate-200">
                <table class="w-full text-sm">
                  <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                    <tr><th class="px-4 py-3 text-left">Step</th><th class="px-4 py-3 text-left">Finding</th><th class="px-4 py-3 text-left">Status</th><th class="px-4 py-3 text-right">Options</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="s in summary" :key="s.key" class="border-t border-slate-100 text-slate-700">
                      <td class="whitespace-nowrap px-4 py-3 font-medium text-slate-900">{{ s.n }}. {{ s.title }}</td>
                      <td class="px-4 py-3">{{ s.finding }}</td>
                      <td class="px-4 py-3"><UiStatusPill :tone="STATUS[v.steps[s.key].status].tone" :label="STATUS[v.steps[s.key].status].label" /></td>
                      <td class="px-4 py-3 text-right"><button :class="BTN_OUTLINE" class="!px-2.5 !py-1.5" @click="step = s.n - 1"><Eye class="h-4 w-4" /> View</button></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="mt-4 flex flex-wrap justify-end gap-2">
                <button v-if="v.recover.loan_id" :class="BTN_OUTLINE" @click="router.push(`/loan-${v.recover.loan_id}`)"><FileText class="h-4 w-4" /> View loan</button>
                <button v-else-if="v.result !== 'NOT_VERIFIED' && v.farmer_id" :class="BTN_PRIMARY" @click="startLoan"><FileText class="h-4 w-4" /> Start loan application</button>
              </div>
            </UiSectionCard>
          </template>

          <!-- Step navigation -->
          <div class="flex justify-between">
            <button :class="BTN_OUTLINE" :disabled="step === 0" @click="step--"><ArrowLeft class="h-4 w-4" /> Back</button>
            <button v-if="step < STEPS.length - 1" :class="BTN_PRIMARY" @click="step++">Next: {{ STEPS[step + 1].title }} <ArrowRight class="h-4 w-4" /></button>
          </div>
        </div>

        <div class="xl:sticky xl:top-[76px] xl:h-[calc(100vh-360px)] xl:min-h-[520px]">
          <FieldHealthMap v-if="cur === 'size' && health" :parcel-code="parcelId" :months="hMonths" :seed="health.seed" v-model:index="hIdx" :mode="hMode" />
          <ParcelMiniMap v-else :parcel-code="parcelId" basemap="satellite" :neighbours="cur !== 'verify'" />
        </div>
      </div>
    </template>

    <ApplyLoanModal v-if="applying" :parcel="applying.parcel" :score="applying.score" @close="applying = null" @submitted="() => { applying = null; load() }" />
  </div>
</template>
