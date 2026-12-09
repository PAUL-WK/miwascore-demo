<script setup>
defineProps(['title', 'description'])
</script>

<template>
  <div class="flex justify-between items-center rounded-lg bg-white shadow-sm px-4 py-3 border border-gray-100 mb-4">
    <div>
      <h1 class="text-base font-semibold text-primary-600 capitalize">{{ title }}</h1>
      <p v-if="description" class="text-sm text-gray-500 leading-relaxed">{{ description }}</p>
    </div>
    <div class="flex items-center gap-2">
      <slot />
    </div>
  </div>
</template>
