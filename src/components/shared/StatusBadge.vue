<script setup>
defineProps(['status'])

const classes = {
  SUBMITTED:    'bg-blue-100 text-blue-700',
  UNDER_REVIEW: 'bg-purple-100 text-purple-700',
  APPROVED:     'bg-amber-100 text-amber-700',
  DISBURSED:    'bg-green-100 text-green-700',
  ACTIVE:       'bg-green-100 text-green-700',
  DEFAULTED:    'bg-red-200 text-red-800',
  REPAID:       'bg-gray-100 text-gray-500',
  REJECTED:     'bg-red-100 text-red-700',
  CLOSED:       'bg-gray-100 text-gray-400',
  DRAFT:        'bg-gray-100 text-gray-600',
}
</script>

<template>
  <span :class="['text-xs font-medium px-2 py-0.5 rounded-full', classes[status] ?? 'bg-gray-100 text-gray-700']">
    {{ status?.replace(/_/g, ' ') ?? status }}
  </span>
</template>
