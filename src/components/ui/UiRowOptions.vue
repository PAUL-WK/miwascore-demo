<script setup>
// Bordered ⋮ button with a small menu (rendered on <body> so table overflow never clips it)
import { ref, onBeforeUnmount } from 'vue'
import { MoreVertical } from 'lucide-vue-next'
const props = defineProps({
  items: { type: Array, default: () => [] },   // { label, icon?, danger?, onClick, hidden? }
  labelled: { type: Boolean, default: false }, // "Options ⋮" style
})
const open = ref(false)
const pos = ref({ top: 0, left: 0 })
const btn = ref(null)
function toggle(e) {
  e.stopPropagation()
  if (open.value) return close()
  const r = btn.value.getBoundingClientRect()
  pos.value = { top: r.bottom + 4, left: Math.max(8, r.right - 192) }
  open.value = true
  setTimeout(() => {
    window.addEventListener('click', close, { once: true })
    window.addEventListener('scroll', close, { once: true, capture: true })
  })
}
function close() { open.value = false }
function pick(item, e) { e.stopPropagation(); close(); item.onClick?.() }
onBeforeUnmount(() => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true) })
</script>

<template>
  <button
    ref="btn" type="button" aria-haspopup="menu" :aria-expanded="open"
    class="inline-flex h-9 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
    :class="labelled ? 'px-3 text-sm' : 'w-9'" title="Options" @click="toggle"
  >
    <span v-if="labelled">Options</span><MoreVertical class="h-4 w-4" />
  </button>
  <teleport to="body">
    <div v-if="open" role="menu" class="fixed z-[60] w-48 overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg" :style="{ top: pos.top + 'px', left: pos.left + 'px' }">
      <button
        v-for="it in props.items.filter(i => !i.hidden)" :key="it.label" role="menuitem"
        class="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm hover:bg-slate-50"
        :class="it.danger ? 'text-red-700' : 'text-slate-700'" @click="pick(it, $event)"
      >
        <component :is="it.icon" v-if="it.icon" class="h-4 w-4 opacity-70" />{{ it.label }}
      </button>
    </div>
  </teleport>
</template>
