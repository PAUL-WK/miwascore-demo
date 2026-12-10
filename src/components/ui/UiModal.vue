<script setup>
// Plain modal: title bar, scrollable body, footer for actions
import { X } from 'lucide-vue-next'
defineProps({ title: String, width: { type: String, default: 'max-w-lg' } })
defineEmits(['close'])
</script>

<template>
  <teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" @mousedown.self="$emit('close')">
      <div class="flex max-h-[92vh] w-full flex-col rounded-lg bg-white shadow-xl" :class="width" role="dialog" aria-modal="true">
        <div class="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 class="text-[15px] font-medium text-brand-700">{{ title }}</h2>
          <button class="rounded p-1 text-slate-500 hover:bg-slate-100" title="Close" @click="$emit('close')"><X class="h-5 w-5" /></button>
        </div>
        <div class="flex-1 overflow-y-auto px-5 py-4"><slot /></div>
        <div v-if="$slots.footer" class="flex justify-end gap-2 border-t border-slate-200 px-5 py-3"><slot name="footer" /></div>
      </div>
    </div>
  </teleport>
</template>
