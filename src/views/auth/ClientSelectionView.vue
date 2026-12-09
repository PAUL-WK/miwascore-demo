<template>
  <div class="min-h-screen bg-surface-50">
    <!-- Header -->
    <div class="bg-white border-b border-gray-100 px-6 py-4 flex items-center justify-between">
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-xl bg-primary-600 flex items-center justify-center">
          <BadgeDollarSign class="w-5 h-5 text-white" />
        </div>
        <div>
          <p class="font-bold text-gray-800 leading-tight">AgriSense</p>
          <p class="text-gray-400 text-xs">Finance Portal</p>
        </div>
      </div>
      <div class="flex items-center gap-4">
        <span class="text-sm text-gray-500">{{ authStore.user?.firstName }} {{ authStore.user?.lastName }}</span>
        <Button size="small" severity="secondary" outlined label="Sign out" @click="authStore.logout()" />
      </div>
    </div>

    <!-- Body -->
    <div class="max-w-5xl mx-auto px-6 py-12">
      <div class="mb-10 text-center">
        <h1 class="text-3xl font-bold text-gray-800 mb-2">Select a Client</h1>
        <p class="text-gray-500">Choose which institution you want to work with</p>
      </div>

      <!-- Search -->
      <div class="flex justify-center mb-8">
        <IconField class="w-full max-w-md">
          <InputIcon><i class="pi pi-search" /></InputIcon>
          <InputText v-model="search" placeholder="Search clients..." class="w-full" />
        </IconField>
      </div>

      <!-- Error -->
      <div v-if="error" class="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm text-center">
        {{ error }}
      </div>

      <!-- Grid -->
      <div v-if="filtered.length === 0" class="text-center text-gray-400 py-20">
        No clients found matching "{{ search }}".
      </div>
      <div v-else class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-5">
        <button
          v-for="client in filtered"
          :key="client.id"
          @click="select(client.id)"
          :disabled="loadingId !== null"
          class="group relative flex flex-col items-center justify-center gap-3 bg-white border border-gray-200
                 rounded-2xl p-6 shadow-sm hover:shadow-md hover:border-primary-400 hover:-translate-y-1
                 transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed text-left w-full"
          :class="{ 'border-primary-500 ring-2 ring-primary-200': loadingId === client.id }"
        >
          <!-- Logo / initial placeholder -->
          <div class="w-16 h-16 rounded-xl bg-primary-50 flex items-center justify-center overflow-hidden">
            <img v-if="client.logoUrl" :src="client.logoUrl" :alt="client.name" class="w-full h-full object-contain" />
            <span v-else class="text-2xl font-bold text-primary-600">{{ initials(client.name) }}</span>
          </div>

          <div class="text-center">
            <p class="font-semibold text-gray-800 text-sm leading-tight">{{ client.name }}</p>
            <p v-if="client.sector" class="text-xs text-gray-400 mt-1">{{ formatSector(client.sector) }}</p>
            <p v-else class="text-xs text-gray-300 mt-1">{{ client.clientCode }}</p>
          </div>

          <!-- Loading spinner overlay -->
          <div v-if="loadingId === client.id" class="absolute inset-0 rounded-2xl bg-white/70 flex items-center justify-center">
            <i class="pi pi-spin pi-spinner text-primary-600 text-xl" />
          </div>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/authStore.js'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import { BadgeDollarSign } from 'lucide-vue-next'

const router = useRouter()
const authStore = useAuthStore()

const search = ref('')
const loadingId = ref(null)
const error = ref(null)

const filtered = computed(() => {
  const q = search.value.toLowerCase()
  return (authStore.availableClients || []).filter(c =>
    c.name.toLowerCase().includes(q) || c.clientCode?.toLowerCase().includes(q)
  )
})

const initials = (name) =>
  name.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase()

const formatSector = (sector) =>
  sector?.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) ?? ''

const select = async (clientId) => {
  if (loadingId.value) return
  error.value = null
  loadingId.value = clientId
  try {
    await authStore.switchClient(clientId)
    await router.push('/dashboard')
  } catch (e) {
    error.value = e.message || 'Failed to select client. Please try again.'
    loadingId.value = null
  }
}
</script>
