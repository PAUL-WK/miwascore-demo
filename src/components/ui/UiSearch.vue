<script setup>
import { Search, X } from 'lucide-vue-next'
defineProps({ modelValue: { type: String, default: '' }, placeholder: { type: String, default: 'Search' } })
defineEmits(['update:modelValue'])
</script>

<template>
  <div class="relative w-full max-w-xs">
    <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    <input
      :value="modelValue" :placeholder="placeholder" type="text"
      class="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-8 text-sm text-slate-800 placeholder-slate-400 focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600"
      @input="$emit('update:modelValue', $event.target.value)"
    />
    <button v-if="modelValue" class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:bg-slate-100" title="Clear" @click="$emit('update:modelValue', '')">
      <X class="h-4 w-4" />
    </button>
  </div>
</template>
