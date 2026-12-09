<script setup>
import { computed } from 'vue'
import { TONE, STATUS_TONE } from './styles.js'
const props = defineProps({ status: String, label: String, tone: String })
const cls = computed(() => TONE[props.tone || STATUS_TONE[props.status] || 'slate'])
const text = computed(() => props.label ?? (props.status || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase()))
</script>

<template>
  <span class="inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium" :class="cls">{{ text }}</span>
</template>
