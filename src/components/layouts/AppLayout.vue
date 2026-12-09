<script setup>
import { ref } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import SideBar from './navigation/SideBar.vue'
import NavBar from './navigation/NavBar.vue'
import { DEMO_MODE, resetDemoData } from '@/demo/mockServer.js'

const collapsed = ref(false)
const route = useRoute()
const toggleSidebar = () => { collapsed.value = !collapsed.value }

// Two-step reset (no browser confirm dialog: sandboxed hosts block it)
const confirmingReset = ref(false)
function reset() {
  if (!confirmingReset.value) {
    confirmingReset.value = true
    setTimeout(() => { confirmingReset.value = false }, 4000)
    return
  }
  resetDemoData()
  window.location.hash = '#/dashboard'
  window.location.reload()
}
</script>

<template>
  <div class="min-h-screen bg-[#f3f5f8]">
    <SideBar :collapsed="collapsed" />
    <NavBar :collapsed="collapsed" @toggle-sidebar="toggleSidebar" />
    <main :class="['pt-[64px] transition-all duration-300', collapsed ? 'ml-16' : 'ml-60']">
      <div v-if="DEMO_MODE" class="flex items-center justify-between gap-3 bg-amber-50 border-b border-amber-200 px-5 py-1.5 text-xs text-amber-800">
        <span><strong>Demo</strong> · sample data, Mumias zone</span>
        <button @click="reset" class="font-semibold underline hover:text-amber-900">
          {{ confirmingReset ? 'Click again to confirm reset' : 'Reset demo data' }}
        </button>
      </div>
      <div v-if="route.meta.fullScreen" class="h-[calc(100vh-64px)] overflow-hidden">
        <RouterView />
      </div>
      <div v-else class="p-4">
        <RouterView />
      </div>
    </main>
  </div>
</template>
