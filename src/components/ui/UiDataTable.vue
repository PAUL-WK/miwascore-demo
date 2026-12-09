<script setup>
// Standard data table: grey header, sortable columns, row slots, ⋮ options column, paginator.
// Client mode sorts and pages `rows` itself; server mode (server=true) shows `rows` as one page of `total`.
import { ref, computed, watch } from 'vue'
import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-vue-next'
import UiPaginator from './UiPaginator.vue'

const props = defineProps({
  columns: { type: Array, required: true },     // { key, label, sortable?, align?, sortValue?(row), class?, width? }
  rows: { type: Array, default: () => [] },
  rowKey: { type: String, default: 'id' },
  loading: Boolean,
  emptyText: { type: String, default: 'No records found.' },
  clickable: Boolean,
  server: Boolean,
  total: { type: Number, default: null },
  page: { type: Number, default: 0 },
  size: { type: Number, default: 10 },
  defaultSort: { type: Object, default: null },  // { key, dir: 'asc' | 'desc' }
})
const emit = defineEmits(['row-click', 'update:page', 'update:size'])

const sortKey = ref(props.defaultSort?.key ?? null)
const sortDir = ref(props.defaultSort?.dir ?? 'asc')
const localPage = ref(0)
const localSize = ref(props.size)

const curPage = computed(() => (props.server ? props.page : localPage.value))
const curSize = computed(() => (props.server ? props.size : localSize.value))

function toggleSort(col) {
  if (!col.sortable) return
  if (sortKey.value === col.key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else { sortKey.value = col.key; sortDir.value = 'asc' }
  localPage.value = 0
}
const sorted = computed(() => {
  if (props.server || !sortKey.value) return props.rows
  const col = props.columns.find(c => c.key === sortKey.value)
  const get = col?.sortValue || (r => r[sortKey.value])
  const dir = sortDir.value === 'asc' ? 1 : -1
  return [...props.rows].sort((a, b) => {
    const x = get(a), y = get(b)
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir
  })
})
const visible = computed(() => (props.server ? props.rows : sorted.value.slice(localPage.value * localSize.value, (localPage.value + 1) * localSize.value)))
const totalCount = computed(() => (props.server ? (props.total ?? props.rows.length) : props.rows.length))

watch(() => props.rows.length, () => { if (!props.server && localPage.value * localSize.value >= props.rows.length) localPage.value = 0 })

function setPage(p) { props.server ? emit('update:page', p) : (localPage.value = p) }
function setSize(s) { props.server ? emit('update:size', s) : (localSize.value = s) }
const alignCls = a => (a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left')
</script>

<template>
  <div class="overflow-hidden rounded-lg border border-slate-200 bg-white">
    <div class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead class="bg-slate-100">
          <tr>
            <th
              v-for="col in columns" :key="col.key" scope="col"
              class="whitespace-nowrap px-4 py-3.5 text-xs font-semibold uppercase tracking-wide text-slate-700"
              :class="[alignCls(col.align), col.headClass]" :style="col.width ? { width: col.width } : null"
            >
              <button v-if="col.sortable" class="inline-flex items-center gap-1.5 uppercase hover:text-slate-900" @click="toggleSort(col)">
                {{ col.label }}
                <ArrowUp v-if="sortKey === col.key && sortDir === 'asc'" class="h-3.5 w-3.5 text-brand-700" />
                <ArrowDown v-else-if="sortKey === col.key" class="h-3.5 w-3.5 text-brand-700" />
                <ArrowUpDown v-else class="h-3.5 w-3.5 text-slate-400" />
              </button>
              <span v-else>{{ col.label }}</span>
            </th>
          </tr>
        </thead>
        <tbody v-if="loading">
          <tr v-for="i in Math.min(curSize, 8)" :key="i" class="border-t border-slate-100">
            <td :colspan="columns.length" class="px-4 py-3"><div class="h-5 animate-pulse rounded bg-slate-100" /></td>
          </tr>
        </tbody>
        <tbody v-else-if="!visible.length">
          <tr><td :colspan="columns.length" class="px-4 py-12 text-center text-slate-500">{{ emptyText }}</td></tr>
        </tbody>
        <tbody v-else>
          <tr
            v-for="row in visible" :key="row[rowKey]"
            class="border-t border-slate-100 text-slate-700 transition-colors hover:bg-slate-50"
            :class="clickable ? 'cursor-pointer' : ''" @click="clickable && emit('row-click', row)"
          >
            <td v-for="col in columns" :key="col.key" class="px-4 py-3" :class="[alignCls(col.align), col.class]" @click="col.key === 'options' && $event.stopPropagation()">
              <slot :name="`cell-${col.key}`" :row="row" :value="row[col.key]">{{ row[col.key] ?? '—' }}</slot>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="border-t border-slate-200">
      <UiPaginator :total="totalCount" :page="curPage" :size="curSize" @update:page="setPage" @update:size="setSize" />
    </div>
  </div>
</template>
