<script setup>
defineProps(['title', 'value', 'unit', 'change', 'changeLabel', 'icon', 'iconColor'])

const colorMap = {
  primary: 'bg-primary-50 text-primary-600',
  success: 'bg-green-50 text-green-600',
  warning: 'bg-amber-50 text-amber-600',
  danger:  'bg-red-50 text-red-600',
  info:    'bg-blue-50 text-blue-600',
}
</script>

<template>
  <div class="bg-white rounded-lg shadow-sm border border-gray-100 p-4 flex items-start gap-3">
    <div v-if="icon" :class="['w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0', colorMap[iconColor ?? 'primary']]">
      <component :is="icon" class="w-5 h-5" />
    </div>
    <div class="flex-1 min-w-0">
      <p class="text-xs text-gray-500 font-medium uppercase tracking-wide truncate">{{ title }}</p>
      <p class="text-2xl font-bold text-gray-800 mt-0.5">
        {{ value }}<span v-if="unit" class="text-sm font-normal text-gray-500 ml-1">{{ unit }}</span>
      </p>
      <p v-if="change !== undefined" class="text-xs mt-1" :class="change >= 0 ? 'text-green-600' : 'text-red-600'">
        {{ change >= 0 ? '↑' : '↓' }} {{ Math.abs(change) }}%
        <span class="text-gray-400">{{ changeLabel }}</span>
      </p>
    </div>
  </div>
</template>
