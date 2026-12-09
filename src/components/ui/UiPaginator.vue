<script setup>
import { computed } from 'vue'
import { ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight } from 'lucide-vue-next'
const props = defineProps({
  total: { type: Number, default: 0 },
  page: { type: Number, default: 0 },          // 0-based
  size: { type: Number, default: 10 },
  sizeOptions: { type: Array, default: () => [10, 20, 50, 100] },
})
const emit = defineEmits(['update:page', 'update:size'])
const pages = computed(() => Math.max(1, Math.ceil(props.total / props.size)))
const from = computed(() => (props.total ? props.page * props.size + 1 : 0))
const to = computed(() => Math.min(props.total, (props.page + 1) * props.size))
// Window of up to five page numbers around the current page
const windowPages = computed(() => {
  const n = pages.value, cur = props.page
  let start = Math.max(0, cur - 2)
  const end = Math.min(n, start + 5)
  start = Math.max(0, end - 5)
  return Array.from({ length: end - start }, (_, i) => start + i)
})
const go = p => emit('update:page', Math.min(pages.value - 1, Math.max(0, p)))
</script>

<template>
  <div class="flex flex-wrap items-center justify-center gap-x-2 gap-y-2 px-4 py-3 text-sm text-slate-500">
    <span class="whitespace-nowrap">Showing {{ from }} to {{ to }} of {{ total }}</span>
    <select
      :value="size" class="mr-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700 focus:outline-none focus:ring-1 focus:ring-brand-600"
      aria-label="Rows per page" @change="emit('update:size', Number($event.target.value)); emit('update:page', 0)"
    >
      <option v-for="o in sizeOptions" :key="o" :value="o">{{ o }}</option>
    </select>
    <button class="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100 disabled:opacity-30" :disabled="page === 0" title="First page" @click="go(0)"><ChevronsLeft class="h-4 w-4" /></button>
    <button class="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100 disabled:opacity-30" :disabled="page === 0" title="Previous page" @click="go(page - 1)"><ChevronLeft class="h-4 w-4" /></button>
    <button
      v-for="p in windowPages" :key="p"
      class="grid h-10 w-10 place-items-center rounded-full tabular-nums transition-colors"
      :class="p === page ? 'bg-brand-400 font-medium text-white' : 'text-slate-600 hover:bg-slate-100'"
      @click="go(p)"
    >{{ p + 1 }}</button>
    <button class="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100 disabled:opacity-30" :disabled="page >= pages - 1" title="Next page" @click="go(page + 1)"><ChevronRight class="h-4 w-4" /></button>
    <button class="grid h-9 w-9 place-items-center rounded-full hover:bg-slate-100 disabled:opacity-30" :disabled="page >= pages - 1" title="Last page" @click="go(pages - 1)"><ChevronsRight class="h-4 w-4" /></button>
  </div>
</template>
