import 'primeicons/primeicons.css'
import './index.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import piniaPersistedState from 'pinia-plugin-persistedstate'
import { updateTokenCache } from '@/services/api.js'
import PrimeVue from 'primevue/config'
import Aura from '@primevue/themes/aura'
import { definePreset } from '@primevue/themes'
// Navy primary to match the standard admin look (LIMS)
const Brand = definePreset(Aura, { semantic: { primary: { 50: '#eef2f9', 100: '#d9e2f2', 200: '#b6c6e5', 300: '#8aa3d2', 400: '#5d7cba', 500: '#3d5f9f', 600: '#2c4b86', 700: '#1f3c74', 800: '#182f5c', 900: '#122347', 950: '#0b162d' } } })
import ToastService from 'primevue/toastservice'
import ConfirmationService from 'primevue/confirmationservice'
import router from './router/index.js'
import App from './App.vue'
import { fmtDate, fmtDateTime, kes, kesShort } from '@/utils/format.js'

// Seed in-memory token cache from localStorage on page load/refresh
const stored = (() => {
  try {
    const raw = localStorage.getItem('agrisense-finance-auth')
    return raw ? JSON.parse(raw) : {}
  } catch { return {} }
})()

const accessToken = stored?.tokens?.accessToken ?? null
const clientID    = stored?.currentClient?.id ?? null

const app = createApp(App)
const pinia = createPinia()
pinia.use(piniaPersistedState)
app.use(pinia)

try {
  if (accessToken) updateTokenCache(accessToken, clientID)
} catch { /* ignore */ }

// Shared display formats available in every template
Object.assign(app.config.globalProperties, { $date: fmtDate, $dateTime: fmtDateTime, $kes: kes, $kesShort: kesShort })

app.use(router)
app.use(PrimeVue, {
  theme: {
    preset: Brand,
    options: { darkModeSelector: '.dark' },
  },
})
app.use(ToastService)
app.use(ConfirmationService)

app.mount('#app')
