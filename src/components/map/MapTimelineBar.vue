<script setup>
// Timeline under a map: play, year arrows and one dot per month. Same controls as the AgriSense institution map.
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { Play, Pause, ChevronLeft, ChevronRight, LineChart } from 'lucide-vue-next'
import { monthLabel, monthShort } from '@/utils/monthly.js'

const props = defineProps({
  months: { type: Array, required: true },     // ['2026-01', '2026-02', ...]
  modelValue: { type: Number, required: true }, // index into months
  trend: { type: Boolean, default: null },      // null hides the Trend button
  speed: { type: Number, default: 1500 },
})
const emit = defineEmits(['update:modelValue', 'update:trend'])

const cur = computed(() => props.months[props.modelValue] || props.months[props.months.length - 1] || '')
const year = computed(() => cur.value.slice(0, 4))
const years = computed(() => [...new Set(props.months.map(m => m.slice(0, 4)))])
const inYear = computed(() => props.months.map((m, i) => ({ m, i })).filter(x => x.m.startsWith(year.value)))

function go(i) { emit('update:modelValue', Math.max(0, Math.min(props.months.length - 1, i))) }
function stepYear(dir) {
  const y = years.value[years.value.indexOf(year.value) + dir]
  if (!y) return
  const list = props.months.map((m, i) => ({ m, i })).filter(x => x.m.startsWith(y))
  go(dir > 0 ? list[0].i : list[list.length - 1].i)
}

const playing = ref(false)
let timer = null
function toggle() {
  if (playing.value) return stop()
  if (props.modelValue >= props.months.length - 1) go(0)
  playing.value = true
  timer = setInterval(() => {
    if (props.modelValue >= props.months.length - 1) return stop()
    go(props.modelValue + 1)
  }, props.speed)
}
function stop() { playing.value = false; clearInterval(timer); timer = null }
watch(() => props.months, stop)
onBeforeUnmount(stop)
defineExpose({ stop })
</script>

<template>
  <div class="flex h-14 select-none items-center gap-3 border-t border-slate-200 bg-white px-3">
    <button
      class="grid h-8 w-8 flex-shrink-0 place-items-center rounded-full border transition-colors"
      :class="playing ? 'border-red-300 bg-red-50 text-red-600' : 'border-brand-300 bg-brand-50 text-brand-700 hover:bg-brand-100'"
      :title="playing ? 'Pause' : 'Play the timeline'"
      @click="toggle"
    >
      <Pause v-if="playing" class="h-4 w-4" /><Play v-else class="ml-0.5 h-4 w-4" />
    </button>

    <div class="flex flex-shrink-0 items-center rounded-md border border-slate-300">
      <button class="px-1 py-1 text-slate-500 hover:text-slate-900 disabled:opacity-30" :disabled="years.indexOf(year) <= 0" title="Previous year" @click="stop(); stepYear(-1)"><ChevronLeft class="h-4 w-4" /></button>
      <span class="w-11 text-center text-sm font-medium tabular-nums text-slate-800">{{ year }}</span>
      <button class="px-1 py-1 text-slate-500 hover:text-slate-900 disabled:opacity-30" :disabled="years.indexOf(year) >= years.length - 1" title="Next year" @click="stop(); stepYear(1)"><ChevronRight class="h-4 w-4" /></button>
    </div>

    <div class="relative flex min-w-0 flex-1 items-center self-stretch">
      <div class="pointer-events-none absolute left-2 right-2 top-[22px] h-px bg-slate-300" />
      <button
        v-for="x in inYear" :key="x.m"
        class="relative flex flex-1 flex-col items-center pt-4"
        :title="monthLabel(x.m)"
        @click="stop(); go(x.i)"
      >
        <span
          class="z-10 h-3 w-3 rounded-full border-2 transition-all"
          :class="x.i === modelValue ? 'scale-125 border-brand-700 bg-brand-700' : x.i < modelValue ? 'border-brand-400 bg-brand-100' : 'border-slate-400 bg-white hover:border-brand-500'"
        />
        <span class="mt-1 text-[11px] leading-none" :class="x.i === modelValue ? 'font-medium text-brand-700' : 'text-slate-500'">{{ monthShort(x.m) }}</span>
      </button>
    </div>

    <span class="hidden w-[72px] flex-shrink-0 text-right text-sm font-medium text-slate-800 sm:block">{{ cur ? monthLabel(cur) : '' }}</span>
    <button
      v-if="trend !== null"
      class="flex flex-shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm transition-colors"
      :class="trend ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'"
      @click="emit('update:trend', !trend)"
    >
      <LineChart class="h-4 w-4" /> Trend
    </button>
  </div>
</template>
