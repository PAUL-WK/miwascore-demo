<script setup>
import { ref, reactive, computed } from 'vue'
import { X, Loader, BadgeDollarSign, AlertTriangle } from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'
import { useAuthStore } from '@/stores/authStore'
import { useRouter } from 'vue-router'

const props = defineProps({
  parcel: { type: Object, required: true },
  score:  { type: Object, default: null },
})
const emit   = defineEmits(['close', 'submitted'])
const store  = useFarmerStore()
const router = useRouter()
const errMsg = ref('')

const form = reactive({
  bankName: useAuthStore().currentClient?.name || '',
  bankInstitutionId: '',
  loanProductName: '',
  requestedAmountKes: '',
  interestRateAnnual: 14,
  loanTenorMonths: 18,
})

const ceiling = computed(() => props.score?.loanCeilingKes ?? null)
const score   = computed(() => props.score?.compositeScore ?? null)
const scoreClass = computed(() => {
  if (score.value == null) return 'text-gray-400'
  return score.value >= 70 ? 'text-green-600' : score.value >= 40 ? 'text-amber-600' : 'text-red-500'
})

async function submit() {
  errMsg.value = ''
  if (!form.bankName)             { errMsg.value = 'Bank name is required.'; return }
  if (!form.requestedAmountKes)   { errMsg.value = 'Loan amount is required.'; return }
  if (!props.score)               { errMsg.value = 'No credit score found for this parcel. Run EO processing first.'; return }

  const amount = Number(form.requestedAmountKes)
  if (ceiling.value && amount > ceiling.value) {
    errMsg.value = `Amount exceeds loan ceiling of KES ${Number(ceiling.value).toLocaleString()}.`
    return
  }

  try {
    const result = await store.submitLoan({
      parcel_id: props.parcel.parcelCode,
      parcel_credit_score_id: props.score.id,
      bank_name: form.bankName,
      bank_institution_id: form.bankInstitutionId || undefined,
      loan_product_name: form.loanProductName || undefined,
      requested_amount_kes: amount,
      interest_rate_annual: Number(form.interestRateAnnual) / 100,
      loan_tenor_months: Number(form.loanTenorMonths),
    })
    emit('submitted', result)
    router.push('/pipeline')
  } catch (err) {
    errMsg.value = err.message || 'Submission failed.'
  }
}
</script>

<template>
  <teleport to="body">
    <div class="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-md flex flex-col">

        <!-- Header -->
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div class="flex items-center gap-2">
            <BadgeDollarSign class="w-5 h-5 text-primary-500" />
            <h2 class="text-base font-bold text-gray-800">Apply for Loan</h2>
          </div>
          <button @click="emit('close')" class="text-gray-400 hover:text-gray-600"><X class="w-5 h-5" /></button>
        </div>

        <div class="px-6 py-5 space-y-5">

          <!-- Parcel & score summary -->
          <div class="bg-gray-50 rounded-lg px-4 py-3 text-sm space-y-1.5">
            <div class="flex justify-between">
              <span class="text-gray-500">Parcel</span>
              <span class="font-semibold text-gray-800">{{ parcel.parcelCode }} · {{ parcel.parcelName }}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-gray-500">Area</span>
              <span class="font-medium text-gray-700">{{ parcel.areaHectares ? `${parcel.areaHectares} ha` : '—' }}</span>
            </div>
            <div v-if="score != null" class="flex justify-between">
              <span class="text-gray-500">MiwaScore</span>
              <span class="font-bold" :class="scoreClass">{{ score.toFixed(1) }}</span>
            </div>
            <div v-if="ceiling" class="flex justify-between">
              <span class="text-gray-500">Loan Ceiling</span>
              <span class="font-bold text-primary-600">KES {{ Number(ceiling).toLocaleString() }}</span>
            </div>
            <div v-if="!score" class="flex items-center gap-2 text-amber-600">
              <AlertTriangle class="w-4 h-4 flex-shrink-0" />
              <span class="text-xs">No credit score yet — EO processing must complete first.</span>
            </div>
          </div>

          <!-- Form -->
          <div class="space-y-4">
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Bank Name <span class="text-red-500">*</span></label>
              <input v-model="form.bankName" type="text" placeholder="KCB, Equity, Co-op…" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Loan Product</label>
              <input v-model="form.loanProductName" type="text" placeholder="Agri Input Loan, Crop Finance…" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Requested Amount (KES) <span class="text-red-500">*</span></label>
              <input v-model="form.requestedAmountKes" type="number" min="0" :max="ceiling || undefined" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              <p v-if="ceiling" class="text-xs text-gray-400 mt-1">Max: KES {{ Number(ceiling).toLocaleString() }}</p>
            </div>
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">Interest Rate (% p.a.)</label>
                <input v-model.number="form.interestRateAnnual" type="number" step="0.1" min="0" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">Tenor (months)</label>
                <input v-model.number="form.loanTenorMonths" type="number" min="1" max="60" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
            </div>
          </div>

          <p v-if="errMsg" class="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{{ errMsg }}</p>
        </div>

        <!-- Footer -->
        <div class="px-6 py-4 border-t border-gray-100 flex gap-3">
          <button @click="emit('close')" class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2 rounded-lg hover:bg-gray-50">Cancel</button>
          <button @click="submit" :disabled="store.isSaving || !score" class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600 disabled:opacity-50 flex items-center justify-center gap-2">
            <Loader v-if="store.isSaving" class="w-4 h-4 animate-spin" />
            {{ store.isSaving ? 'Submitting…' : 'Submit Application' }}
          </button>
        </div>
      </div>
    </div>
  </teleport>
</template>
