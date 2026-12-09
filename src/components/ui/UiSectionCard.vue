<script setup>
defineProps({ title: String })
</script>

<template>
  <section class="rounded-lg border border-slate-200 bg-white">
    <header v-if="title || $slots.actions" class="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
      <h2 class="text-[15px] font-medium text-brand-700">{{ title }}</h2>
      <div class="flex items-center gap-2"><slot name="actions" /></div>
    </header>
    <div class="p-4"><slot /></div>
  </section>
</template>
