<template>
  <div class="min-h-screen flex">
    <!-- Left panel -->
    <div class="hidden lg:flex lg:w-1/2 relative overflow-hidden">
      <img :src="bgUrl" alt="Sugarcane fields" class="w-full h-full object-cover" />
      <div class="absolute inset-0 bg-gradient-to-br from-primary-900/80 to-primary-600/60 flex flex-col justify-between p-12">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center">
            <BadgeDollarSign class="w-6 h-6 text-white" />
          </div>
          <div>
            <p class="text-white font-bold text-xl leading-tight">AgriSense</p>
            <p class="text-white/70 text-sm">Finance Portal</p>
          </div>
        </div>
        <div>
          <h2 class="text-white text-4xl font-medium leading-tight mb-3">AgriSense Finance</h2>
          <p class="text-white/70 text-lg">Crop-based lending for sugarcane farmers.</p>
        </div>
      </div>
    </div>

    <!-- Right panel -->
    <div class="flex-1 flex items-center justify-center p-8 bg-surface-50">
      <div class="w-full max-w-md">
        <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
          <div class="mb-8">
            <h1 class="text-2xl font-bold text-gray-800">Welcome back</h1>
            <p class="text-gray-500 text-sm mt-1">Sign in to your AgriSense Finance account</p>
          </div>
          <div v-if="DEMO_MODE" class="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <p class="font-medium">Demo</p>
            <p class="mt-0.5">Sample data. Sign in with any email and password.</p>
          </div>
          <form @submit.prevent="onSubmit" class="space-y-4">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <InputText v-model="email" v-bind="emailAttrs" :invalid="!!errors.email" class="w-full" size="small" placeholder="Enter your email" />
              <p v-if="errors.email" class="mt-1 text-xs text-red-500">{{ errors.email }}</p>
            </div>
            <div>
              <div class="flex items-center justify-between mb-1">
                <label class="block text-sm font-medium text-gray-700">Password</label>
                <RouterLink to="/forgot-password" class="text-xs text-primary-600 hover:underline">Forgot password?</RouterLink>
              </div>
              <Password v-model="password" v-bind="passwordAttrs" :invalid="!!errors.password" class="w-full" inputClass="w-full" size="small" placeholder="Enter password" :feedback="false" toggleMask />
              <p v-if="errors.password" class="mt-1 text-xs text-red-500">{{ errors.password }}</p>
            </div>
            <Button type="submit" label="Sign In" :loading="loading" class="w-full bg-primary-500 text-white mt-2" />
          </form>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
const bgUrl = `${import.meta.env.BASE_URL}sugarcane-bg.jpg`
import { ref } from 'vue'
import { useRouter, RouterLink } from 'vue-router'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/zod'
import { z } from 'zod'
import InputText from 'primevue/inputtext'
import Password from 'primevue/password'
import Button from 'primevue/button'
import { useAuthStore } from '@/stores/authStore'
import { useToast } from 'primevue/usetoast'
import { BadgeDollarSign } from 'lucide-vue-next'
import { DEMO_MODE } from '@/demo/mockServer.js'

const router = useRouter()
const authStore = useAuthStore()
const toast = useToast()
const loading = ref(false)

const schema = toTypedSchema(z.object({
  email:    z.string().email('Invalid email address').min(1, 'Email is required'),
  password: z.string().min(1, 'Password is required'),
}))

const { handleSubmit, defineField, errors } = useForm({
  validationSchema: schema,
  initialValues: DEMO_MODE ? { email: 'demo@agrisense.co.ke', password: 'demo' } : undefined,
})
const [email, emailAttrs]       = defineField('email')
const [password, passwordAttrs] = defineField('password')

const onSubmit = handleSubmit(async (values) => {
  loading.value = true
  try {
    await authStore.login(values.email, values.password)
    const clients = authStore.availableClients || []
    const isAdmin = authStore.user?.userType === 'ADMIN'
    if (isAdmin || clients.length > 1) {
      router.push('/select-client')
    } else {
      router.push('/dashboard')
    }
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Login Failed', detail: e.message || 'Invalid credentials', life: 4000 })
  } finally {
    loading.value = false
  }
})
</script>
