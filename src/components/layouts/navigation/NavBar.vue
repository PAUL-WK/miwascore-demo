<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'
import { useFarmerStore } from '@/stores/farmerStore'
import { Menu as MenuIcon, Bell, LogOut, ChevronDown, Building2, Landmark } from 'lucide-vue-next'

defineProps(['collapsed'])
defineEmits(['toggle-sidebar'])

const authStore = useAuthStore()
const farmerStore = useFarmerStore()
const router = useRouter()

const showSwitcher = ref(false)
const switching = ref(false)

const userInitials = computed(() => {
  const u = authStore.user
  if (!u) return 'U'
  return `${u.firstName?.[0] ?? ''}${u.lastName?.[0] ?? ''}`.toUpperCase() || 'U'
})

const otherClients = computed(() =>
  (authStore.availableClients || []).filter(c => c.id !== authStore.currentClient?.id)
)

const isBank = computed(() =>
  authStore.currentClient?.sector === 'FINANCIAL_INSTITUTION'
)

const sectorLabel = computed(() => {
  const s = authStore.currentClient?.sector
  if (!s) return null
  if (s === 'FINANCIAL_INSTITUTION') return 'Bank / Finance'
  return s.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())
})

async function switchTo(clientId) {
  if (switching.value) return
  switching.value = true
  showSwitcher.value = false
  try {
    await authStore.switchClient(clientId)
    farmerStore.resetForClientSwitch()
    router.push('/')
  } finally {
    switching.value = false
  }
}

const logout = () => {
  authStore.logout()
  router.push('/login')
}
</script>

<template>
  <header
    :class="[
      'fixed right-0 top-0 z-30 flex h-[64px] items-center border-b border-slate-200 bg-white px-4 transition-all duration-300',
      collapsed ? 'left-16' : 'left-60'
    ]"
  >
    <button class="mr-3 rounded-md p-1.5 text-slate-500 hover:bg-slate-100" title="Toggle menu" @click="$emit('toggle-sidebar')">
      <MenuIcon class="h-5 w-5" />
    </button>

    <!-- Institution selector -->
    <div v-if="authStore.currentClient" class="relative">
      <button
        class="flex min-w-[240px] items-center justify-between gap-3 rounded-md border border-slate-300 bg-white px-3 py-2 text-left hover:bg-slate-50"
        :class="switching ? 'opacity-50' : ''" :disabled="!otherClients.length" @click="showSwitcher = !showSwitcher"
      >
        <span class="flex items-center gap-2 truncate">
          <Landmark class="h-4 w-4 flex-shrink-0 text-brand-700" />
          <span class="truncate text-[15px] font-medium text-brand-700">{{ authStore.currentClient.name }}</span>
        </span>
        <ChevronDown v-if="otherClients.length" class="h-4 w-4 text-slate-500" :class="showSwitcher ? 'rotate-180' : ''" />
      </button>
      <div v-if="showSwitcher" class="absolute left-0 top-full z-50 mt-1 w-full min-w-[240px] overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg">
        <button
          v-for="c in otherClients" :key="c.id"
          class="flex w-full flex-col px-3 py-2 text-left hover:bg-slate-50" @click="switchTo(c.id)"
        >
          <span class="text-sm text-slate-800">{{ c.name }}</span>
          <span class="text-xs text-slate-500">{{ c.sector || c.clientCode }}</span>
        </button>
      </div>
    </div>

    <div class="flex-1" />

    <div class="flex items-center gap-3">
      <button class="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" title="Notifications"><Bell class="h-5 w-5" /></button>
      <div class="hidden text-right sm:block">
        <p class="text-sm font-medium leading-tight text-slate-800">{{ authStore.user?.firstName }} {{ authStore.user?.lastName }}</p>
        <p class="text-xs leading-tight text-slate-500">{{ authStore.user?.email }}</p>
      </div>
      <div class="flex h-10 w-10 items-center justify-center rounded-full bg-brand-700 text-sm font-medium text-white">{{ userInitials }}</div>
      <button class="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-red-600" title="Sign out" @click="logout"><LogOut class="h-4 w-4" /></button>
    </div>
  </header>
</template>
