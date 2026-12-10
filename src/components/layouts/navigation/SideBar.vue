<script setup>
import { RouterLink, useRoute } from 'vue-router'
import {
  LayoutDashboard, FileText, AlertTriangle, Map, BadgeCheck,
  BadgeDollarSign, Users, MapPin, Layers, Satellite, ClipboardList, Landmark
} from 'lucide-vue-next'
import { useAuthStore } from '@/stores/authStore'

defineProps(['collapsed'])
const route = useRoute()
const auth = useAuthStore()

const navGroups = [
  { title: 'Menu', items: [
    { label: 'Dashboard',       icon: LayoutDashboard, to: '/dashboard' },
    { label: 'Field Verification', icon: BadgeCheck,   to: '/verify', also: ['/verify-', '/field-check'] },
    { label: 'Loans',           icon: FileText,        to: '/pipeline' },
    { label: 'Covenant Alerts', icon: AlertTriangle,   to: '/alerts' },
    { label: 'Risk Maps',       icon: Map,             to: '/maps' },
  ] },
  { title: 'Field Data', items: [
    { label: 'Farmers', icon: Users,  to: '/farmers' },
    { label: 'Parcels', icon: MapPin, to: '/parcels' },
    { label: 'Layers',  icon: Layers, to: '/layers' },
    { label: 'Satellite Indices', icon: Satellite, to: '/satellite', also: ['/satellite-run-'] },
    { label: 'Farmer Register', icon: ClipboardList, to: '/register', also: ['/register-farmer-'] },
    { label: 'Loan Register', icon: Landmark, to: '/register-loans', also: ['/register-loan-'] },
  ] },
]

const isActive = item => route.path === item.to || route.path.startsWith(item.to + '/') || (item.also || []).some(p => route.path.startsWith(p))
</script>

<template>
  <aside
    :class="[
      'fixed left-0 top-0 z-40 flex h-full flex-col border-r border-slate-200 bg-white transition-all duration-300',
      collapsed ? 'w-16' : 'w-60'
    ]"
  >
    <div class="flex h-[64px] flex-shrink-0 items-center border-b border-slate-200 px-4">
      <div class="flex items-center gap-2.5 overflow-hidden">
        <div class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-brand-700">
          <BadgeDollarSign class="h-5 w-5 text-white" />
        </div>
        <div v-if="!collapsed" class="overflow-hidden leading-tight">
          <p class="truncate text-[17px] font-bold text-brand-700">AgriSense</p>
          <p class="truncate text-xs text-slate-500">Finance Portal</p>
        </div>
      </div>
    </div>

    <nav class="flex-1 overflow-y-auto px-3 py-4">
      <div v-for="group in navGroups" :key="group.title" class="mb-5">
        <p v-if="!collapsed" class="px-2 pb-2 text-xs font-medium uppercase text-slate-800">{{ group.title }}</p>
        <div class="space-y-1">
          <RouterLink
            v-for="item in group.items" :key="item.to" :to="item.to"
            class="flex items-center gap-3 rounded-md px-3 py-2.5 text-[15px] text-slate-700 transition-colors hover:bg-slate-100"
            :class="[collapsed ? 'justify-center' : '', isActive(item) ? 'bg-brand-50 font-medium text-brand-700' : '']"
            :title="collapsed ? item.label : undefined"
          >
            <component :is="item.icon" class="h-5 w-5 flex-shrink-0 text-brand-700" />
            <span v-if="!collapsed" class="truncate">{{ item.label }}</span>
          </RouterLink>
        </div>
      </div>
    </nav>

    <div v-if="!collapsed" class="flex items-center gap-2 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
      <span class="h-1.5 w-1.5 rounded-full bg-brand-700" />
      <span class="truncate font-medium">{{ auth.currentClient?.clientCode || 'AgriSense' }}</span>
      <span class="text-slate-300">|</span>
      <span class="font-mono">v1.0.0</span>
    </div>
  </aside>
</template>
