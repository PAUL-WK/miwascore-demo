<template>
  <div class="min-h-screen flex">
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
          <h2 class="text-white text-4xl font-bold leading-tight mb-3">Agri-Finance<br />Risk Intelligence</h2>
          <p class="text-white/70 text-lg">Satellite-driven credit scoring and portfolio risk intelligence.</p>
        </div>
      </div>
    </div>

    <div class="flex-1 flex items-center justify-center p-8 bg-surface-50">
      <div class="w-full max-w-md">
        <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
          <div class="mb-8">
            <h1 class="text-2xl font-bold text-gray-800">Forgot your password?</h1>
            <p class="text-gray-500 text-sm mt-1">Enter your email and we'll send you a reset link.</p>
          </div>

          <div v-if="sent" class="text-center py-4">
            <p class="text-gray-700">If an account exists for <strong>{{ submittedEmail }}</strong>, a password reset link has been sent to it.</p>
            <RouterLink to="/login" class="inline-block mt-6 text-primary-600 font-medium hover:underline">Back to sign in</RouterLink>
          </div>

          <form v-else @submit.prevent="onSubmit" class="space-y-4">
            <div>
              <label class="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <InputText v-model="email" v-bind="emailAttrs" :invalid="!!errors.email" class="w-full" size="small" placeholder="Enter your email" />
              <p v-if="errors.email" class="mt-1 text-xs text-red-500">{{ errors.email }}</p>
            </div>
            <Button type="submit" label="Send reset link" :loading="loading" class="w-full bg-primary-500 text-white mt-2" />
            <div class="text-center">
              <RouterLink to="/login" class="text-sm text-gray-500 hover:text-primary-600 hover:underline">Back to sign in</RouterLink>
            </div>
          </form>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
const bgUrl = `${import.meta.env.BASE_URL}sugarcane-bg.jpg`
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/zod'
import { z } from 'zod'
import InputText from 'primevue/inputtext'
import Button from 'primevue/button'
import { useToast } from 'primevue/usetoast'
import { BadgeDollarSign } from 'lucide-vue-next'
import { authService } from '@/services/authService.js'

const toast = useToast()
const loading = ref(false)
const sent = ref(false)
const submittedEmail = ref('')

const schema = toTypedSchema(z.object({
  email: z.string().email('Invalid email address').min(1, 'Email is required'),
}))

const { handleSubmit, defineField, errors } = useForm({ validationSchema: schema })
const [email, emailAttrs] = defineField('email')

const onSubmit = handleSubmit(async (values) => {
  loading.value = true
  try {
    await authService.forgotPassword(values.email)
    submittedEmail.value = values.email
    sent.value = true
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Request failed', detail: e.message || 'Could not send reset link', life: 4000 })
  } finally {
    loading.value = false
  }
})
</script>
