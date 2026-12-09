<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { X, UserPlus, Loader, Search, CheckSquare, Square, MapPin } from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'

const emit = defineEmits(['close', 'created'])
const store = useFarmerStore()

const step   = ref(1) // 1=personal, 2=contact/banking, 3=assign plot
const errMsg = ref('')

const form = reactive({
  firstName: '', middleName: '', lastName: '',
  nationalId: '', kraPin: '',
  gender: '', dateOfBirth: '',
  phoneNumber: '', altPhoneNumber: '', email: '',
  county: '', subCounty: '', ward: '', village: '',
  bankName: '', accountNumber: '', accountName: '', mpesaNumber: '',
  nextOfKinName: '', nextOfKinPhone: '', nextOfKinRelationship: '',
  registrationSource: 'FINANCE_PORTAL',
})

// ── Step 3: plot selection ────────────────────────────────────────────────
const plotSearch   = ref('')
const selectedPlots = ref(new Set())  // Set of feature ids (UUID strings)

const filteredFeatures = computed(() => {
  const q = plotSearch.value.trim().toLowerCase()
  return store.features.filter(f =>
    !q ||
    (f.plotNo || '').toLowerCase().includes(q) ||
    (f.featureId || '').toLowerCase().includes(q)
  ).slice(0, 50)
})

function togglePlot(id) {
  if (selectedPlots.value.has(id)) selectedPlots.value.delete(id)
  else selectedPlots.value.add(id)
}

// ── Submit ────────────────────────────────────────────────────────────────
async function submit(skipPlots = false) {
  errMsg.value = ''
  if (!form.firstName || !form.lastName || !form.phoneNumber) {
    errMsg.value = 'First name, last name, and phone number are required.'
    return
  }
  try {
    const payload = { ...form }
    if (!payload.dateOfBirth) delete payload.dateOfBirth
    if (!payload.gender) delete payload.gender

    const farmer = await store.registerFarmer(payload)

    // Bulk-assign selected plots
    if (!skipPlots && selectedPlots.value.size > 0) {
      const assignments = store.features
        .filter(f => selectedPlots.value.has(f.id))
        .map((f, i) => ({
          featureId: f.featureId,
          plotNo:    f.plotNo,
          layerId:   f.layerId,
          isPrimary: i === 0,
        }))
      await store.assignFeaturesBulk(farmer.id, assignments)
    }

    emit('created', farmer)
  } catch (err) {
    errMsg.value = err.message || 'Registration failed.'
  }
}

function handleTabClick(i) {
  const target = i + 1
  if (target < step.value) step.value = target          // always allow going back
  else if (target === 3 && step.value === 2) goToStep3() // step 3 needs validation
}

async function goToStep3() {
  errMsg.value = ''
  if (!form.firstName || !form.lastName || !form.phoneNumber) {
    errMsg.value = 'First name, last name, and phone number are required.'
    return
  }
  // Load features if not yet loaded
  if (!store.parcelsLayerId) await store.resolveOrCreateParcelsLayer()
  if (!store.features.length) await store.fetchFeatures(store.parcelsLayerId)
  step.value = 3
}

onMounted(async () => {
  // Pre-load features in the background so step 3 is instant
  if (!store.parcelsLayerId) await store.resolveOrCreateParcelsLayer()
  if (!store.features.length) store.fetchFeatures(store.parcelsLayerId)
})
</script>

<template>
  <teleport to="body">
    <div class="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[92vh] flex flex-col">

        <!-- Header -->
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
          <div class="flex items-center gap-2">
            <UserPlus class="w-5 h-5 text-primary-500" />
            <h2 class="text-base font-bold text-gray-800">Register Farmer</h2>
          </div>
          <button @click="emit('close')" class="text-gray-400 hover:text-gray-600">
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Step tabs -->
        <div class="flex border-b border-gray-100 flex-shrink-0">
          <button
            v-for="(label, i) in ['Personal Details', 'Contact & Banking', 'Assign Plot']"
            :key="i"
            @click="handleTabClick(i)"
            class="flex-1 py-2.5 text-sm font-semibold transition-colors"
            :class="step === i + 1
              ? 'text-primary-600 border-b-2 border-primary-500'
              : step > i + 1 ? 'text-green-600' : 'text-gray-400'"
          >
            {{ label }}
          </button>
        </div>

        <!-- Body -->
        <div class="overflow-y-auto flex-1 px-6 py-5 space-y-4">

          <!-- STEP 1: Personal -->
          <template v-if="step === 1">
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">First Name <span class="text-red-500">*</span></label>
                <input v-model="form.firstName" type="text" placeholder="Jane" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">Middle Name</label>
                <input v-model="form.middleName" type="text" placeholder="Optional" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div class="col-span-2">
                <label class="block text-xs font-semibold text-gray-600 mb-1">Last Name <span class="text-red-500">*</span></label>
                <input v-model="form.lastName" type="text" placeholder="Kamau" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">National ID</label>
                <input v-model="form.nationalId" type="text" placeholder="12345678" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">KRA PIN</label>
                <input v-model="form.kraPin" type="text" placeholder="A000000000Z" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">Gender</label>
                <select v-model="form.gender" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400">
                  <option value="">Select…</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">Date of Birth</label>
                <input v-model="form.dateOfBirth" type="date" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">County</label>
                <input v-model="form.county" type="text" placeholder="Kakamega" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">Sub-County</label>
                <input v-model="form.subCounty" type="text" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">Ward</label>
                <input v-model="form.ward" type="text" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-gray-600 mb-1">Village</label>
                <input v-model="form.village" type="text" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </div>
            </div>
            <div class="flex justify-end pt-2">
              <button @click="step = 2" class="bg-primary-500 text-white text-sm font-semibold px-5 py-2 rounded-lg hover:bg-primary-600">
                Next →
              </button>
            </div>
          </template>

          <!-- STEP 2: Contact & Banking -->
          <template v-else-if="step === 2">
            <div class="space-y-4">
              <p class="text-xs font-bold text-gray-500 uppercase tracking-wide">Contact</p>
              <div class="grid grid-cols-2 gap-4">
                <div class="col-span-2">
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Phone Number <span class="text-red-500">*</span></label>
                  <input v-model="form.phoneNumber" type="tel" placeholder="+254712345678" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
                <div>
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Alt. Phone</label>
                  <input v-model="form.altPhoneNumber" type="tel" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
                <div>
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Email</label>
                  <input v-model="form.email" type="email" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
                <div>
                  <label class="block text-xs font-semibold text-gray-600 mb-1">M-Pesa Number</label>
                  <input v-model="form.mpesaNumber" type="tel" placeholder="+254712345678" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
              </div>

              <p class="text-xs font-bold text-gray-500 uppercase tracking-wide pt-2">Banking</p>
              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Bank Name</label>
                  <input v-model="form.bankName" type="text" placeholder="KCB" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
                <div>
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Account Number</label>
                  <input v-model="form.accountNumber" type="text" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
                <div class="col-span-2">
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Account Name</label>
                  <input v-model="form.accountName" type="text" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
              </div>

              <p class="text-xs font-bold text-gray-500 uppercase tracking-wide pt-2">Next of Kin</p>
              <div class="grid grid-cols-2 gap-4">
                <div class="col-span-2">
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Full Name</label>
                  <input v-model="form.nextOfKinName" type="text" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
                <div>
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Phone</label>
                  <input v-model="form.nextOfKinPhone" type="tel" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
                <div>
                  <label class="block text-xs font-semibold text-gray-600 mb-1">Relationship</label>
                  <input v-model="form.nextOfKinRelationship" type="text" placeholder="Spouse, Parent…" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
                </div>
              </div>
            </div>
          </template>

          <!-- STEP 3: Assign Plot -->
          <template v-else>
            <p class="text-sm text-gray-600">
              Select one or more plots to assign to this farmer. This is optional — you can assign plots later from the Parcels page.
            </p>

            <!-- Selected count badge -->
            <div v-if="selectedPlots.size" class="flex items-center gap-2 text-sm text-primary-700 bg-primary-50 rounded-lg px-3 py-2">
              <MapPin class="w-4 h-4" />
              {{ selectedPlots.size }} plot{{ selectedPlots.size !== 1 ? 's' : '' }} selected
            </div>

            <!-- Search -->
            <div class="relative">
              <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                v-model="plotSearch"
                type="text"
                placeholder="Search by plot number…"
                class="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400"
              />
            </div>

            <!-- Loading -->
            <div v-if="store.featuresLoading" class="space-y-2">
              <div v-for="i in 4" :key="i" class="animate-pulse bg-gray-100 rounded-lg h-10" />
            </div>

            <!-- Empty layer -->
            <div v-else-if="!store.features.length" class="text-center py-6 text-gray-400 text-sm">
              <MapPin class="w-8 h-8 text-gray-300 mx-auto mb-2" />
              No parcels in the layer yet. Upload parcels first from the Parcels page.
            </div>

            <!-- Plot list -->
            <div v-else class="border border-gray-200 rounded-lg max-h-56 overflow-y-auto">
              <button
                v-for="f in filteredFeatures"
                :key="f.id"
                @click="togglePlot(f.id)"
                class="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-gray-50 border-b border-gray-50 last:border-0 transition-colors"
                :class="selectedPlots.has(f.id) ? 'bg-primary-50' : ''"
              >
                <component
                  :is="selectedPlots.has(f.id) ? CheckSquare : Square"
                  class="w-4 h-4 flex-shrink-0"
                  :class="selectedPlots.has(f.id) ? 'text-primary-500' : 'text-gray-300'"
                />
                <div class="min-w-0">
                  <p class="text-sm font-medium text-gray-700">{{ f.plotNo || 'Unnamed' }}</p>
                  <p class="text-xs text-gray-400 font-mono truncate">{{ f.featureId }}</p>
                </div>
              </button>
              <div v-if="!filteredFeatures.length" class="p-4 text-center text-xs text-gray-400">
                No plots match "{{ plotSearch }}"
              </div>
            </div>
          </template>

          <p v-if="errMsg" class="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{{ errMsg }}</p>
        </div>

        <!-- Footer -->
        <div class="px-6 py-4 border-t border-gray-100 flex gap-3 flex-shrink-0">

          <!-- Step 1 footer -->
          <template v-if="step === 1">
            <button @click="step = 2" class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600">
              Next →
            </button>
          </template>

          <!-- Step 2 footer -->
          <template v-else-if="step === 2">
            <button @click="step = 1" class="border border-gray-200 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg hover:bg-gray-50">
              ← Back
            </button>
            <button
              @click="submit(true)"
              :disabled="store.isSaving"
              class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2 rounded-lg hover:bg-gray-50 disabled:opacity-50"
            >
              Register
            </button>
            <button
              @click="goToStep3"
              :disabled="store.isSaving"
              class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <MapPin class="w-4 h-4" />
              Assign Plot →
            </button>
          </template>

          <!-- Step 3 footer -->
          <template v-else>
            <button @click="step = 2" class="border border-gray-200 text-gray-700 text-sm font-semibold px-4 py-2 rounded-lg hover:bg-gray-50">
              ← Back
            </button>
            <button
              @click="submit(false)"
              :disabled="store.isSaving"
              class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Loader v-if="store.isSaving" class="w-4 h-4 animate-spin" />
              {{ store.isSaving ? 'Saving…' : selectedPlots.size ? `Register & Assign ${selectedPlots.size} Plot${selectedPlots.size !== 1 ? 's' : ''}` : 'Register without Plot' }}
            </button>
          </template>

        </div>
      </div>
    </div>
  </teleport>
</template>
