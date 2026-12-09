<script setup>
defineProps({ label: String, value: { default: null } })
</script>

<template>
  <div class="min-w-0">
    <p class="mb-1 text-sm text-slate-600">{{ label }}</p>
    <div class="min-h-[42px] truncate rounded-md bg-slate-100 px-3 py-2.5 text-[15px] text-slate-800">
      <slot>{{ value === null || value === undefined || value === '' ? 'N/A' : value }}</slot>
    </div>
  </div>
</template>
