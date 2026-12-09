<script setup>
// Trend panel that opens along the bottom of a map, with the month on the timeline marked.
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { Chart, registerables } from 'chart.js'
import { ChevronDown, ChevronUp, X } from 'lucide-vue-next'
import { monthShort, monthLabel } from '@/utils/monthly.js'

Chart.register(...registerables)

const props = defineProps({
  title: { type: String, default: 'Trend' },
  months: { type: Array, required: true },
  series: { type: Array, required: true },   // [{ label, data, color, type: 'line'|'bar', dashed, stack }]
  index: { type: Number, default: 0 },
  yMin: { type: Number, default: 0 },
  yMax: { type: Number, default: null },
  yTitle: { type: String, default: '' },
  bands: { type: Boolean, default: false }, // shade Poor / Fair / Good
  stacked: { type: Boolean, default: false },
  chip: { type: String, default: '' },      // e.g. the selected field; shows a clear button
})
const emit = defineEmits(['select', 'close', 'clear'])
const minimized = ref(false)
const el = ref(null)
let chart = null

const overlay = {
  id: 'trendOverlay',
  beforeDatasetsDraw(c) {
    if (!props.bands) return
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
    const sx = x.getPixelForValue(props.index)
    ctx.save()
    ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.moveTo(sx, a.top); ctx.lineTo(sx, a.bottom); ctx.stroke()
    ctx.restore()
  },
}

function datasets() {
  return props.series.map(s => ({
    type: s.type || 'line', label: s.label, data: s.data, stack: s.stack,
    borderColor: s.color, backgroundColor: s.type === 'bar' ? s.color : s.color,
    borderWidth: s.type === 'bar' ? 0 : 2, borderDash: s.dashed ? [5, 4] : undefined, tension: 0.3,
    pointRadius: s.type === 'bar' ? 0 : props.months.map((_, i) => (i === props.index ? 5 : 2.5)),
    pointBackgroundColor: s.color, spanGaps: true, barPercentage: 0.7,
  }))
}

function draw() {
  if (!el.value) return
  chart?.destroy()
  chart = new Chart(el.value, {
    data: { labels: props.months.map(m => `${monthShort(m)} ${m.slice(2, 4)}`), datasets: datasets() },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      onClick: (e, _els, c) => { const i = Math.round(c.scales.x.getValueForPixel(e.x)); if (!Number.isNaN(i)) emit('select', i) },
      plugins: {
        legend: { position: 'right', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: { callbacks: { title: items => monthLabel(props.months[items[0].dataIndex]) } },
      },
      scales: {
        y: { min: props.yMin, max: props.yMax ?? undefined, stacked: props.stacked, grid: { color: '#f1f5f9' }, ticks: { font: { size: 11 } }, title: { display: !!props.yTitle, text: props.yTitle, font: { size: 11 } } },
        x: { stacked: props.stacked, grid: { display: false }, ticks: { font: { size: 11 } } },
      },
    },
    plugins: [overlay],
  })
}
watch(() => props.index, () => { if (!chart) return; chart.data.datasets = datasets(); chart.update('none') })
watch(() => [props.series, props.months, props.yMax, props.stacked, props.bands], () => nextTick(draw), { deep: false })
watch(minimized, m => { if (!m) nextTick(draw) })
onMounted(draw)
onBeforeUnmount(() => chart?.destroy())
</script>

<template>
  <div class="border-t border-slate-200 bg-white">
    <div class="flex h-10 items-center gap-2 border-b border-slate-100 px-3">
      <span class="truncate text-sm font-medium text-brand-700">{{ title }}</span>
      <span v-if="chip" class="flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 py-0.5 pl-2.5 pr-1 text-xs text-brand-700">
        {{ chip }}
        <button class="rounded-full px-1 hover:bg-brand-100" title="Back to all fields" @click="emit('clear')">✕</button>
      </span>
      <span v-else class="text-xs text-slate-500">All fields · click a field to see its own trend</span>
      <span class="flex-1" />
      <span class="text-xs text-slate-500">{{ months[index] ? monthLabel(months[index]) : '' }}</span>
      <button class="rounded p-1 text-slate-500 hover:bg-slate-100" :title="minimized ? 'Expand' : 'Minimise'" @click="minimized = !minimized">
        <ChevronUp v-if="minimized" class="h-4 w-4" /><ChevronDown v-else class="h-4 w-4" />
      </button>
      <button class="rounded p-1 text-slate-500 hover:bg-slate-100" title="Close" @click="emit('close')"><X class="h-4 w-4" /></button>
    </div>
    <div v-show="!minimized" class="h-48 px-3 py-2"><canvas ref="el" /></div>
  </div>
</template>
