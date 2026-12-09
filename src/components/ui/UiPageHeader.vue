<script setup>
defineProps({ title: String, subtitle: String })
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-5 py-3.5">
    <div class="min-w-0">
      <h1 class="text-lg font-medium text-brand-700 leading-tight truncate"><slot name="title">{{ title }}</slot></h1>
      <p v-if="subtitle || $slots.subtitle" class="mt-0.5 text-sm text-slate-600"><slot name="subtitle">{{ subtitle }}</slot></p>
    </div>
    <div class="flex flex-wrap items-center gap-2"><slot /></div>
  </div>
</template>
