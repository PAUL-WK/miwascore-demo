<script setup>
// Monthly crop health (from CVI and NDRE). The month is picked on the map timeline or by clicking the chart.
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { Chart, registerables } from 'chart.js'
import UiSectionCard from '@/components/ui/UiSectionCard.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import { monthLabel, monthShort } from '@/utils/monthly.js'
import { healthColor, healthLabel, healthTone } from './healthScale.js'

Chart.register(...registerables)

const props = defineProps({
  months: { type: Array, required: true },       // monthly composites
  harvests: { type: Array, default: () => [] },  // ISO dates
  modelValue: { type: Number, required: true },  // selected month index
  mode: { type: String, default: 'health' },     // health | ndre | cvi
  title: { type: String, default: 'Crop health' },
})
const emit = defineEmits(['update:modelValue', 'update:mode'])

const sel = computed(() => props.months[props.modelValue] || null)
const MODES = [
  { value: 'health', label: 'Health score' },
  { value: 'ndre', label: 'NDRE' },
  { value: 'cvi', label: 'CVI' },
]

const el = ref(null)
let chart = null
const harvestIdx = () => props.harvests.map(h => props.months.findIndex(m => m.key === h.slice(0, 7))).filter(i => i >= 0)

const overlay = {
  id: 'healthOverlay',
  beforeDatasetsDraw(c) {
    if (props.mode !== 'health') return
    const { ctx, chartArea: a, scales: { y } } = c
    ctx.save()
    ;[[0, 50, 'rgba(220,38,38,0.06)'], [50, 70, 'rgba(234,179,8,0.08)'], [70, 100, 'rgba(22,128,61,0.06)']].forEach(([lo, hi, col]) => {
      ctx.fillStyle = col
      ctx.fillRect(a.left, y.getPixelForValue(hi), a.right - a.left, y.getPixelForValue(lo) - y.getPixelForValue(hi))
    })
    ctx.restore()
  },
  afterDatasetsDraw(c) {
    const { ctx, chartArea: a, scales: { x } } = c
    ctx.save()
    harvestIdx().forEach(i => {
      const px = x.getPixelForValue(i)
      ctx.strokeStyle = '#b91c1c'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke()
      ctx.setLineDash([]); ctx.fillStyle = '#b91c1c'; ctx.font = '11px Roboto, sans-serif'
      ctx.fillText('Harvest', px + 4, a.top + 11)
    })
    const sx = x.getPixelForValue(props.modelValue)
    ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.moveTo(sx, a.top); ctx.lineTo(sx, a.bottom); ctx.stroke()
    ctx.restore()
  },
}

function datasets() {
  const M = props.months, i0 = props.modelValue
  const pointR = M.map((_, i) => (i === i0 ? 6 : 3.5))
  if (props.mode === 'health') {
    return [{
      label: 'Crop health', data: M.map(m => m.health), borderColor: '#1e3a8a', borderWidth: 2, tension: 0.3,
      pointRadius: pointR, pointHoverRadius: 6, pointBackgroundColor: M.map(m => healthColor(m.health)),
      pointBorderColor: M.map((_, i) => (i === i0 ? '#1e3a8a' : '#ffffff')), pointBorderWidth: 1.5,
    }]
  }
  const k = props.mode
  return [
    { label: k === 'ndre' ? 'NDRE' : 'CVI', data: M.map(m => m[k]), borderColor: '#15803d', borderWidth: 2, tension: 0.3, pointRadius: pointR, pointBackgroundColor: '#15803d' },
    { label: 'Expected for crop age', data: M.map(m => m[k + '_expected']), borderColor: '#94a3b8', borderDash: [5, 4], borderWidth: 1.5, tension: 0.3, pointRadius: 0 },
  ]
}
const Y = {
  health: { min: 0, max: 100, ticks: { stepSize: 25 } },
  ndre: { min: 0, max: 0.6, ticks: { stepSize: 0.1 } },
  cvi: { min: 0, max: 8, ticks: { stepSize: 2 } },
}

function draw() {
  if (!el.value) return
  chart?.destroy()
  const y = Y[props.mode]
  chart = new Chart(el.value, {
    type: 'line',
    data: { labels: props.months.map(m => `${monthShort(m.key)} ${m.key.slice(2, 4)}`), datasets: datasets() },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      onClick: (e, _els, c) => { const i = Math.round(c.scales.x.getValueForPixel(e.x)); if (!Number.isNaN(i)) emit('update:modelValue', Math.max(0, Math.min(props.months.length - 1, i))) },
      plugins: {
        legend: { display: props.mode !== 'health', position: 'bottom', labels: { boxWidth: 14, font: { size: 11 } } },
        tooltip: { callbacks: { title: items => monthLabel(props.months[items[0].dataIndex].key) } },
      },
      scales: {
        y: { ...y, ticks: { ...y.ticks, font: { size: 11 } }, grid: { color: '#f1f5f9' } },
        x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      },
    },
    plugins: [overlay],
  })
}
watch(() => props.modelValue, () => { if (!chart) return draw(); chart.data.datasets = datasets(); chart.update('none') })
watch(() => [props.mode, props.months], () => nextTick(draw))
onMounted(draw)
onBeforeUnmount(() => chart?.destroy())
</script>

<template>
  <UiSectionCard :title="title">
    <template #actions>
      <div class="flex rounded-md border border-slate-300 p-0.5 text-sm">
        <button
          v-for="m in MODES" :key="m.value"
          class="rounded px-2.5 py-1"
          :class="mode === m.value ? 'bg-brand-700 text-white' : 'text-slate-700 hover:bg-slate-100'"
          @click="emit('update:mode', m.value)"
        >{{ m.label }}</button>
      </div>
    </template>

    <p v-if="!months.length" class="text-sm text-slate-600">No clear satellite passes over this field yet.</p>
    <template v-else>
      <div class="h-60"><canvas ref="el" /></div>
      <p class="mt-1 text-xs text-slate-500">Monthly average of clear Sentinel-2 passes. Use the timeline under the map, or click the chart, to change the month.</p>

      <div v-if="sel" class="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <UiReadField :label="`Crop health, ${monthLabel(sel.key)}`">
          <span class="flex items-center gap-2"><span class="tabular-nums">{{ sel.health }}</span><UiStatusPill :tone="healthTone(sel.health)" :label="healthLabel(sel.health)" /></span>
        </UiReadField>
        <UiReadField label="NDRE (expected)" :value="`${sel.ndre.toFixed(2)} (${sel.ndre_expected.toFixed(2)})`" />
        <UiReadField label="CVI (expected)" :value="`${sel.cvi.toFixed(1)} (${sel.cvi_expected.toFixed(1)})`" />
        <UiReadField label="Crop age" :value="`${sel.age_months} months`" />
      </div>
      <p class="mt-3 text-xs text-slate-500">
        Crop health = ½ NDRE score + ½ CVI score. Each index is compared with healthy cane of the same age.
        NDRE = (NIR − Red edge) / (NIR + Red edge). CVI = NIR × Red / Green².
      </p>
    </template>
  </UiSectionCard>
</template>
