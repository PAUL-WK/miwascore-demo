<script setup>
// Underline tabs: list filters and record sections
defineProps({ tabs: { type: Array, required: true }, modelValue: { default: null } })
defineEmits(['update:modelValue'])
</script>

<template>
  <div class="flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
    <button
      v-for="t in tabs" :key="String(t.value)" role="tab" :aria-selected="modelValue === t.value"
      class="-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-[15px] transition-colors"
      :class="modelValue === t.value ? 'border-brand-700 font-medium text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'"
      @click="$emit('update:modelValue', t.value)"
    >
      {{ t.label }}<span v-if="t.count != null" class="ml-1.5 text-xs" :class="modelValue === t.value ? 'text-brand-700' : 'text-slate-400'">{{ t.count }}</span>
    </button>
  </div>
</template>
