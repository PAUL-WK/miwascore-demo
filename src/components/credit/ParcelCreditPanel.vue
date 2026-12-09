<script setup>
// MiwaScore panel for one field: score breakdown, crop-based loan limit,
// and the field's historical yield track record (satellite vs weighbridge).
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { Chart, registerables } from 'chart.js'
import { Gauge, History, Satellite, Scale, AlertTriangle, CheckCircle2 } from 'lucide-vue-next'
import { creditService } from '@/services/creditService'

Chart.register(...registerables)

const props = defineProps({
  parcelCode: { type: String, required: true },
  section: { type: String, default: 'all' },   // 'score' | 'track' | 'all'
})

const history  = ref([])
const track    = ref(null)
const loading  = ref(true)
const errMsg   = ref('')
const yieldCanvas = ref(null)
const chsCanvas   = ref(null)
let yieldChart = null, chsChart = null

const score = computed(() => history.value[0] || null)

const BAND = {
  LOW:    { label: 'Low risk',    cls: 'bg-green-100 text-green-700', ring: 'text-green-600' },
  MEDIUM: { label: 'Medium risk', cls: 'bg-amber-100 text-amber-700', ring: 'text-amber-600' },
  HIGH:   { label: 'High risk',   cls: 'bg-red-100 text-red-700',     ring: 'text-red-600' },
}

const components = computed(() => {
  const s = score.value
  if (!s) return []
  return [
    { key: 'chs',  label: 'Crop health (CHS)',   weight: 40, value: s.crop_health_score, note: 'vs neighbouring fields of same age' },
    { key: 'area', label: 'Verified area',       weight: 25, value: s.area_match_score,  note: `${s.verified_area_ha} ha mapped vs ${s.declared_area_ha} ha declared` },
    { key: 'soil', label: 'Soil baseline',       weight: 20, value: s.soil_score,        note: 'soil suitability for cane' },
    { key: 'rep',  label: 'Repayment / delivery history', weight: 15, value: s.farmer_reliability_score, note: 'past deliveries to the miller' },
  ]
})

const DELIVERY = {
  MATCHED:     { label: 'Delivered',    cls: 'bg-green-100 text-green-700' },
  PARTIAL:     { label: 'Partial',      cls: 'bg-amber-100 text-amber-700' },
  NO_DELIVERY: { label: 'No delivery',  cls: 'bg-red-100 text-red-700' },
}

const kes = n => n != null ? `KES ${Math.round(n).toLocaleString()}` : '—'
const barColor = v => v >= 70 ? 'bg-green-500' : v >= 40 ? 'bg-amber-500' : 'bg-red-500'
const fmtDate = d => d ? new Date(d).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '—'

async function load() {
  loading.value = true
  errMsg.value = ''
  try {
    const [h, t] = await Promise.all([
      creditService.getParcelScoreRaw(props.parcelCode, 12),
      creditService.getParcelTrackRecord(props.parcelCode).catch(() => null),
    ])
    history.value = h
    track.value = t
  } catch (e) {
    errMsg.value = e.message
  } finally {
    loading.value = false
    await nextTick()
    drawCharts()
  }
}

function drawCharts() {
  yieldChart?.destroy(); chsChart?.destroy()
  const cycles = track.value?.cycles || []
  if (yieldCanvas.value && cycles.length) {
    yieldChart = new Chart(yieldCanvas.value, {
      type: 'bar',
      data: {
        labels: cycles.map(c => [c.cycle_label.replace('Previous stand · ', 'Prev. '), fmtDate(c.harvest_date)]),
        datasets: [
          { label: 'Satellite estimate (t)', data: cycles.map(c => c.sat_yield_tonnes), backgroundColor: '#86efac', borderRadius: 3 },
          { label: 'Weighbridge delivered (t)', data: cycles.map(c => c.delivered_tonnes ?? 0), backgroundColor: cycles.map(c => c.delivery_status === 'MATCHED' ? '#15803d' : '#dc2626'), borderRadius: 3 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
        scales: { y: { beginAtZero: true, title: { display: true, text: 'Tonnes of cane', font: { size: 11 } } }, x: { ticks: { font: { size: 10 } } } },
      },
    })
  }
  const hist = history.value.slice().reverse()
  if (chsCanvas.value && hist.length) {
    chsChart = new Chart(chsCanvas.value, {
      type: 'line',
      data: {
        labels: hist.map(s => new Date(s.date_created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })),
        datasets: [{ label: 'CHS', data: hist.map(s => s.crop_health_score), borderColor: '#16a34a', backgroundColor: 'rgba(22,163,74,0.08)', fill: true, tension: 0.3, pointRadius: 2 }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { min: 0, max: 100, ticks: { stepSize: 25, font: { size: 10 } } }, x: { ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 } } },
      },
    })
  }
}

watch(() => props.parcelCode, load)
onMounted(load)
onBeforeUnmount(() => { yieldChart?.destroy(); chsChart?.destroy() })
</script>

<template>
  <div class="space-y-6">
    <div v-if="loading" class="space-y-4">
      <div class="animate-pulse bg-gray-100 rounded-xl h-48" />
      <div class="animate-pulse bg-gray-100 rounded-xl h-64" />
    </div>

    <div v-else-if="errMsg || !score" class="bg-white rounded-lg border border-slate-200 p-8 text-center text-sm text-gray-400">
      No satellite score for this field yet.
    </div>

    <template v-else>
      <!-- MiwaScore card -->
      <div v-if="section !== 'track'" class="bg-white rounded-lg border border-slate-200">
        <div class="flex items-center justify-between px-5 py-4 border-b border-gray-50">
          <div class="flex items-center gap-2">
            <Gauge class="w-4 h-4 text-gray-500" />
            <h2 class="text-[15px] font-medium text-brand-700">MiwaScore · crop-based credit</h2>
          </div>
          <span class="text-xs text-gray-400">Satellite pass {{ $date(score.date_created) }} · valid to {{ $date(score.score_valid_until) }}</span>
        </div>

        <div class="grid md:grid-cols-3 gap-5 p-5">
          <!-- Score -->
          <div class="flex flex-col items-center justify-center text-center rounded-lg bg-gray-50 p-4">
            <p class="text-xs uppercase font-semibold text-gray-400">Composite score</p>
            <p class="text-4xl font-bold mt-1" :class="BAND[score.risk_band]?.ring">{{ score.composite_score.toFixed(1) }}</p>
            <span class="mt-2 text-xs font-semibold px-2 py-0.5 rounded-full" :class="BAND[score.risk_band]?.cls">{{ BAND[score.risk_band]?.label }}</span>
          </div>

          <!-- Components -->
          <div class="md:col-span-2 space-y-3">
            <div v-for="c in components" :key="c.key">
              <div class="flex items-baseline justify-between text-sm">
                <span class="font-medium text-gray-700">{{ c.label }} <span class="text-xs text-gray-400">· {{ c.weight }}%</span></span>
                <span class="font-semibold text-gray-800">{{ Number(c.value).toFixed(0) }}</span>
              </div>
              <div class="mt-1 h-2 rounded-full bg-gray-100 overflow-hidden">
                <div class="h-full rounded-full" :class="barColor(c.value)" :style="{ width: `${Math.min(100, c.value)}%` }" />
              </div>
              <p class="text-xs text-gray-400 mt-0.5">{{ c.note }}</p>
            </div>
          </div>
        </div>

        <!-- Loan sizing -->
        <div class="grid grid-cols-2 md:grid-cols-3 gap-3 px-5 pb-5 text-sm">
          <div class="rounded-lg border border-gray-100 p-3">
            <p class="text-xs text-gray-400">Forecast yield</p>
            <p class="font-semibold text-gray-800">{{ score.predicted_yield_tonnes_total }} t</p>
            <p class="text-xs text-gray-400">{{ score.predicted_yield_t_ha }} t/ha · {{ Math.round(score.predicted_yield_confidence * 100) }}% conf.</p>
          </div>
          <div class="rounded-lg border border-gray-100 p-3">
            <p class="text-xs text-gray-400">Expected cane value</p>
            <p class="font-semibold text-gray-800">{{ kes(score.predicted_revenue_kes) }}</p>
            <p class="text-xs text-gray-400">at KES 5,300 / t</p>
          </div>
          <div class="rounded-lg border border-gray-100 p-3">
            <p class="text-xs text-gray-400">Advance rate</p>
            <p class="font-semibold text-gray-800">{{ Math.round(score.advance_rate * 100) }}%</p>
            <p class="text-xs text-gray-400">set by risk band</p>
          </div>
          <div class="rounded-lg border border-primary-200 bg-primary-50 p-3">
            <p class="text-xs text-primary-700">Crop-based loan limit</p>
            <p class="font-bold text-primary-700">{{ kes(score.loan_ceiling_kes) }}</p>
            <p class="text-xs text-primary-600">value × advance rate</p>
          </div>
          <div class="rounded-lg border border-gray-100 p-3">
            <p class="text-xs text-gray-400">Harvest window</p>
            <p class="font-semibold text-gray-800">{{ fmtDate(score.expected_harvest_date) }}</p>
            <p class="text-xs text-gray-400">crop age {{ score.growth_stage_month }} months</p>
          </div>
        </div>

        <div class="px-5 pb-5">
          <p class="text-xs font-semibold text-gray-500 mb-1">Crop Health Score — last {{ history.length }} satellite passes</p>
          <div class="h-32"><canvas ref="chsCanvas" /></div>
        </div>
      </div>

      <!-- Track record -->
      <div v-if="track && section !== 'score'" class="bg-white rounded-lg border border-slate-200">
        <div class="flex items-center justify-between px-5 py-4 border-b border-gray-50">
          <div class="flex items-center gap-2">
            <History class="w-4 h-4 text-gray-500" />
            <h2 class="text-[15px] font-medium text-brand-700">Track record · historical yields</h2>
          </div>
          <span class="hidden 2xl:flex items-center gap-1 text-xs text-gray-400"><Satellite class="w-3.5 h-3.5" /> Satellite archive vs weighbridge</span>
        </div>

        <div class="grid grid-cols-2 md:grid-cols-3 gap-3 p-5 text-sm">
          <div class="rounded-lg bg-gray-50 p-3">
            <p class="text-xs text-gray-400">Cycles observed</p>
            <p class="font-semibold text-gray-800">{{ track.summary.cycles_observed }}</p>
            <p class="text-xs text-gray-400">over {{ track.summary.years_covered }} years</p>
          </div>
          <div class="rounded-lg bg-gray-50 p-3">
            <p class="text-xs text-gray-400">Average yield</p>
            <p class="font-semibold text-gray-800">{{ track.summary.avg_sat_yield_t_ha ?? '—' }} t/ha</p>
          </div>
          <div class="rounded-lg bg-gray-50 p-3">
            <p class="text-xs text-gray-400">Ratoon decline</p>
            <p class="font-semibold text-gray-800">{{ track.summary.ratoon_decline_pct != null ? track.summary.ratoon_decline_pct + '%' : '—' }}</p>
            <p class="text-xs text-gray-400">vs plant crop</p>
          </div>
          <div class="rounded-lg bg-gray-50 p-3">
            <p class="text-xs text-gray-400">Total delivered</p>
            <p class="font-semibold text-gray-800">{{ track.summary.total_delivered_tonnes }} t</p>
          </div>
          <div class="rounded-lg bg-gray-50 p-3">
            <p class="text-xs text-gray-400">Satellite vs weighbridge</p>
            <p class="font-semibold text-gray-800">{{ track.summary.sat_vs_weighbridge_error_pct != null ? '±' + track.summary.sat_vs_weighbridge_error_pct + '%' : '—' }}</p>
            <p class="text-xs text-gray-400">mean difference</p>
          </div>
          <div class="rounded-lg p-3" :class="track.summary.side_selling_flags ? 'bg-red-50' : 'bg-green-50'">
            <p class="text-xs" :class="track.summary.side_selling_flags ? 'text-red-600' : 'text-green-700'">Deliveries matched</p>
            <p class="font-semibold flex items-center gap-1" :class="track.summary.side_selling_flags ? 'text-red-700' : 'text-green-700'">
              <AlertTriangle v-if="track.summary.side_selling_flags" class="w-4 h-4" />
              <CheckCircle2 v-else class="w-4 h-4" />
              {{ track.summary.delivery_match_rate }}%
            </p>
            <p class="text-xs" :class="track.summary.side_selling_flags ? 'text-red-600' : 'text-green-700'">
              {{ track.summary.side_selling_flags ? `${track.summary.side_selling_flags} possible side-sale${track.summary.side_selling_flags > 1 ? 's' : ''}` : 'no side-selling flags' }}
            </p>
          </div>
        </div>

        <div class="px-5">
          <div class="h-60"><canvas ref="yieldCanvas" /></div>
          <p class="text-xs text-gray-400 mt-1">Red bars: harvest seen from satellite with a missing or short weighbridge delivery.</p>
        </div>

        <div class="overflow-x-auto p-5">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-xs uppercase text-gray-400 border-b border-gray-100">
                <th class="py-2 pr-3 font-semibold">Cycle</th>
                <th class="py-2 pr-3 font-semibold">Grown</th>
                <th class="py-2 pr-3 font-semibold text-right">Peak NDRE</th>
                <th class="py-2 pr-3 font-semibold text-right">Satellite t/ha</th>
                <th class="py-2 pr-3 font-semibold text-right">Satellite t</th>
                <th class="py-2 pr-3 font-semibold text-right">Delivered t</th>
                <th class="py-2 font-semibold">Weighbridge</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-50">
              <tr v-for="c in track.cycles.slice().reverse()" :key="c.start_date">
                <td class="py-2 pr-3 font-medium text-gray-700">{{ c.cycle_label }}</td>
                <td class="py-2 pr-3 text-gray-500">{{ fmtDate(c.start_date) }} – {{ fmtDate(c.harvest_date) }} <span class="text-xs">({{ c.duration_months }} mo)</span></td>
                <td class="py-2 pr-3 text-right text-gray-700">{{ c.peak_ndre.toFixed(2) }}</td>
                <td class="py-2 pr-3 text-right text-gray-700">{{ c.sat_yield_t_ha }}</td>
                <td class="py-2 pr-3 text-right text-gray-700">{{ c.sat_yield_tonnes }}</td>
                <td class="py-2 pr-3 text-right font-semibold text-gray-800">{{ c.delivered_tonnes ?? '—' }}</td>
                <td class="py-2"><span class="text-xs font-semibold px-2 py-0.5 rounded-full" :class="DELIVERY[c.delivery_status]?.cls">{{ DELIVERY[c.delivery_status]?.label }}</span></td>
              </tr>
            </tbody>
          </table>
          <p class="flex items-center gap-1 text-xs text-gray-400 mt-3"><Scale class="w-3.5 h-3.5" /> Sources: {{ track.data_sources.join(' · ') }}</p>
        </div>
      </div>
    </template>
  </div>
</template>
