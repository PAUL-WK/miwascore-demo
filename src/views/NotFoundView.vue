<template>
  <div class="min-h-screen flex items-center justify-center bg-surface-50">
    <div class="text-center">
      <p class="text-6xl font-bold text-primary-400">404</p>
      <p class="text-gray-500 mt-3 text-lg">Page not found</p>
      <RouterLink to="/dashboard" class="inline-block mt-6 text-primary-600 font-medium hover:underline">Go to Dashboard →</RouterLink>
    </div>
  </div>
</template>

<script setup>
import { RouterLink } from 'vue-router'
</script>
