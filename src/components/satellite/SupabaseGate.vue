<script setup>
// Shows the page only when Supabase is set up and the user is signed in.
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { LogIn, Loader2 } from 'lucide-vue-next'
import { supabaseConfigured } from '@/services/supabase.js'
import { satelliteService } from '@/services/satelliteService.js'
import UiSectionCard from '@/components/ui/UiSectionCard.vue'
import { BTN_PRIMARY } from '@/components/ui/styles.js'

const emit = defineEmits(['ready'])
const session = ref(null)
const ready = ref(false)
// tell the page when it can load data (first sign-in, or the session changing user)
watch(() => session.value?.user?.id, id => { if (id) emit('ready') })
const email = ref(''), password = ref(''), busy = ref(false), err = ref('')
let sub = null

onMounted(async () => {
  if (!supabaseConfigured) { ready.value = true; return }
  try { session.value = await satelliteService.getSession() } catch { session.value = null }
  sub = satelliteService.onAuthChange(s => { session.value = s })
  ready.value = true
})
onBeforeUnmount(() => sub?.unsubscribe())

async function signIn() {
  err.value = ''; busy.value = true
  try { session.value = await satelliteService.signIn(email.value.trim(), password.value) }
  catch (e) { err.value = e.message }
  finally { busy.value = false }
}
defineExpose({ signOut: () => satelliteService.signOut() })
</script>

<template>
  <div v-if="!ready" class="flex items-center gap-2 p-6 text-sm text-slate-500"><Loader2 class="h-4 w-4 animate-spin" /> Loading</div>

  <UiSectionCard v-else-if="!supabaseConfigured" title="Supabase is not connected">
    <div class="space-y-2 text-sm text-slate-700">
      <p>Satellite runs and their results are stored in Supabase. To connect this page, build the app with:</p>
      <pre class="rounded-md bg-slate-100 p-3 text-xs">VITE_SUPABASE_URL=https://&lt;project&gt;.supabase.co
VITE_SUPABASE_ANON_KEY=&lt;anon public key&gt;</pre>
      <p>For GitHub Pages, add both as repository variables. Setup steps are in <span class="font-mono">docs/satellite-indices.md</span>.</p>
    </div>
  </UiSectionCard>

  <div v-else-if="!session" class="mx-auto max-w-md">
    <UiSectionCard title="Sign in to Supabase">
      <form class="space-y-3" @submit.prevent="signIn">
        <p class="text-sm text-slate-600">Field boundaries and results are only visible to signed-in users.</p>
        <label class="block text-sm text-slate-600">Email
          <input v-model="email" type="email" required autocomplete="username" class="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
        </label>
        <label class="block text-sm text-slate-600">Password
          <input v-model="password" type="password" required autocomplete="current-password" class="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
        </label>
        <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>
        <button type="submit" :class="BTN_PRIMARY" :disabled="busy">
          <Loader2 v-if="busy" class="h-4 w-4 animate-spin" /><LogIn v-else class="h-4 w-4" /> Sign in
        </button>
      </form>
    </UiSectionCard>
  </div>

  <slot v-else :session="session" />
</template>
