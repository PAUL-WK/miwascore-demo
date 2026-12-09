<script setup>
// Basemap switcher shown on a map corner (same options as the river prototype)
import { ref } from 'vue'
import { Globe, Check } from 'lucide-vue-next'
import { BASEMAPS } from './basemaps.js'

defineProps({ modelValue: { type: String, required: true }, position: { type: String, default: 'top-right' } })
const emit = defineEmits(['update:modelValue'])
const open = ref(false)
function pick(k) { emit('update:modelValue', k); open.value = false }
</script>

<template>
  <div class="absolute z-10" :class="position === 'top-left' ? 'left-2 top-2' : 'right-2 top-2'">
    <button
      class="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50"
      title="Basemap" @click="open = !open"
    >
      <Globe class="h-4 w-4 text-brand-700" /> {{ BASEMAPS.find(b => b.key === modelValue)?.label }}
    </button>
    <div v-if="open" class="mt-1 w-44 overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg" :class="position === 'top-left' ? '' : 'ml-auto'">
      <button
        v-for="b in BASEMAPS" :key="b.key"
        class="flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-slate-50"
        :class="b.key === modelValue ? 'font-medium text-brand-700' : 'text-slate-700'" @click="pick(b.key)"
      >
        {{ b.label }} <Check v-if="b.key === modelValue" class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>
