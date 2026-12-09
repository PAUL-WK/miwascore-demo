<template>
  <div class="min-h-screen flex items-center justify-center p-8 bg-surface-50">
    <div class="w-full max-w-md">
      <div class="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
        <div class="mb-8">
          <h1 class="text-2xl font-bold text-gray-800">Set new password</h1>
          <p class="text-gray-500 text-sm mt-1">Choose a new password for your account.</p>
        </div>

        <div v-if="done" class="text-center py-4">
          <p class="text-gray-700 font-medium">Password updated successfully.</p>
          <RouterLink to="/login" class="inline-block mt-6 text-primary-600 font-medium hover:underline">Sign in →</RouterLink>
        </div>

        <form v-else @submit.prevent="onSubmit" class="space-y-4">
          <div>
            <label class="block text-sm font-medium text-gray-700 mb-1">New Password</label>
            <Password v-model="password" v-bind="passwordAttrs" :invalid="!!errors.password" class="w-full" inputClass="w-full" size="small" placeholder="New password" toggleMask />
            <p v-if="errors.password" class="mt-1 text-xs text-red-500">{{ errors.password }}</p>
          </div>
          <Button type="submit" label="Set Password" :loading="loading" class="w-full bg-primary-500 text-white mt-2" />
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useRoute, RouterLink } from 'vue-router'
import { useForm } from 'vee-validate'
import { toTypedSchema } from '@vee-validate/zod'
import { z } from 'zod'
import Password from 'primevue/password'
import Button from 'primevue/button'
import { useToast } from 'primevue/usetoast'
import { authService } from '@/services/authService.js'

const route = useRoute()
const toast = useToast()
const loading = ref(false)
const done = ref(false)

const schema = toTypedSchema(z.object({
  password: z.string().min(8, 'Password must be at least 8 characters'),
}))

const { handleSubmit, defineField, errors } = useForm({ validationSchema: schema })
const [password, passwordAttrs] = defineField('password')

const onSubmit = handleSubmit(async (values) => {
  const token = route.query.token
  if (!token) {
    toast.add({ severity: 'error', summary: 'Invalid link', detail: 'Reset token missing', life: 4000 })
    return
  }
  loading.value = true
  try {
    await authService.resetPassword(token, values.password)
    done.value = true
  } catch (e) {
    toast.add({ severity: 'error', summary: 'Reset failed', detail: e.message || 'Could not reset password', life: 4000 })
  } finally {
    loading.value = false
  }
})
</script>
