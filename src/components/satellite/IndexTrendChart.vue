<script setup>
// Index values over time for one field, with the recorded date, detected harvests
// and the expected harvest window marked.
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { Chart, registerables } from 'chart.js'
import { indexInfo } from '@/utils/satelliteIndices.js'

Chart.register(...registerables)

const props = defineProps({
  values: { type: Array, default: () => [] },     // indices_harmonized rows: { period_start, ndre, cire, … }
  indices: { type: Array, default: () => [] },
  monthly: { type: Boolean, default: true },
  recordedDate: { type: String, default: null },
  harvests: { type: Array, default: () => [] },   // [{ harvest_date, window_start, window_end }]
  expected: { type: Array, default: null },       // [from, to]
})

const COLORS = ['#1f3c74', '#16803d', '#b45309', '#7c3aed', '#be123c', '#0e7490', '#4d7c0f']
const el = ref(null)
let chart = null

const keyOf = d => (props.monthly ? String(d).slice(0, 7) : String(d).slice(0, 10))
function nearestIndex(labels, d) {
  if (!d) return -1
  const k = keyOf(d)
  let best = -1
  labels.forEach((l, i) => { if (l <= k) best = i })
  return best
}

const markers = {
  id: 'satMarkers',
  beforeDatasetsDraw(c) {
    const { ctx, chartArea: a, scales: { x } } = c
    const labels = c.data.labels
    const xAt = i => x.getPixelForValue(i)
    const band = (i0, i1, color) => {
      if (i0 < 0 && i1 < 0) return
      const p0 = xAt(Math.max(0, i0)), p1 = xAt(i1 < 0 ? labels.length - 1 : i1)
      ctx.fillStyle = color
      ctx.fillRect(Math.min(p0, p1) - 3, a.top, Math.abs(p1 - p0) + 6, a.bottom - a.top)
    }
    const line = (i, color, dash) => {
      if (i < 0) return
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash(dash)
      ctx.beginPath(); ctx.moveTo(xAt(i), a.top); ctx.lineTo(xAt(i), a.bottom); ctx.stroke()
    }
    ctx.save()
    if (props.expected?.[0]) band(nearestIndex(labels, props.expected[0]), nearestIndex(labels, props.expected[1]), 'rgba(234,179,8,0.14)')
    props.harvests.forEach(h => {
      band(nearestIndex(labels, h.window_start), nearestIndex(labels, h.window_end), 'rgba(220,38,38,0.10)')
      line(nearestIndex(labels, h.harvest_date), '#b91c1c', [])
    })
    line(nearestIndex(labels, props.recordedDate), '#334155', [5, 4])
    ctx.restore()
  },
}

function draw() {
  chart?.destroy()
  if (!el.value) return
  const labels = props.values.map(v => keyOf(v.period_start))
  const axes = [...new Set(props.indices.map(i => indexInfo(i).axis))]
  const axisId = ax => (axes.length > 1 && ax === 'ci' ? 'y1' : 'y')
  const datasets = props.indices.map((ix, n) => ({
    label: indexInfo(ix).label,
    data: props.values.map(v => v[ix] ?? null),
    borderColor: COLORS[n % COLORS.length],
    backgroundColor: COLORS[n % COLORS.length],
    yAxisID: axisId(indexInfo(ix).axis),
    pointRadius: props.monthly ? 2.5 : 1.5,
    borderWidth: 2,
    tension: 0.25,
    spanGaps: false,
  }))
  const scales = {
    x: { ticks: { maxTicksLimit: 14, autoSkip: true }, grid: { display: false } },
    y: { title: { display: true, text: axes.length > 1 || axes[0] !== 'ci' ? 'Index (ratio)' : 'Index' } },
  }
  if (axes.length > 1) scales.y1 = { position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Chlorophyll index' } }
  chart = new Chart(el.value, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom' } },
      scales,
    },
    plugins: [markers],
  })
}

onMounted(draw)
watch(() => [props.values, props.indices, props.harvests, props.expected, props.recordedDate], draw, { deep: true })
onBeforeUnmount(() => chart?.destroy())
</script>

<template>
  <div class="h-80"><canvas ref="el" /></div>
</template>
