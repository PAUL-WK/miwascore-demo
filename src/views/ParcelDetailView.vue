<script setup>
// One field as a record: tabs for its details, MiwaScore, yield track record, farmers and loans; map at the right.
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ArrowLeft, UserPlus, CheckCircle, Eye, BadgeCheck } from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'
import { farmerService } from '@/services/farmerService'
import { creditService } from '@/services/creditService'
import { kes, fmtDate } from '@/utils/format.js'
import ParcelCreditPanel from '@/components/credit/ParcelCreditPanel.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSectionCard from '@/components/ui/UiSectionCard.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import ParcelMiniMap from '@/components/ui/ParcelMiniMap.vue'
import FieldHealthMap from '@/components/map/FieldHealthMap.vue'
import HealthTrendCard from '@/components/credit/HealthTrendCard.vue'
import { toMonthly } from '@/utils/monthly.js'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'

const props = defineProps({ parcelId: { type: String, required: true } })
const router = useRouter()
const route = useRoute()
const store = useFarmerStore()

const tab = ref(route.query.tab || 'field')
const parcel = ref(null)
const loans = ref([])
const health = ref(null), hIdx = ref(0), hMode = ref('health')
const hMonths = computed(() => toMonthly(health.value?.passes || []))
async function loadHealth() {
  try {
    health.value = await creditService.getFieldHealth(props.parcelId)
    hIdx.value = Math.max(0, toMonthly(health.value.passes).length - 1)
  } catch { health.value = null }
}
watch(tab, t => { if (t === 'health' && !health.value) loadHealth() }, { immediate: true })
watch(() => props.parcelId, () => { health.value = null; if (tab.value === 'health') loadHealth() })
const loading = ref(true)
const feature = computed(() => store.features.find(f => f.featureId === props.parcelId) || null)

const tabs = computed(() => [
  { label: 'Field', value: 'field' },
  { label: 'Crop health', value: 'health' },
  { label: 'MiwaScore', value: 'score' },
  { label: 'Track record', value: 'track' },
  { label: 'Farmers', value: 'farmers', count: store.featureFarmers.length },
  { label: 'Loans', value: 'loans', count: loans.value.length },
])

// assign farmer
const showAssign = ref(false), assignSearch = ref(''), assignErr = ref(''), assignOk = ref(false), selectedFarmerId = ref('')
const farmerOptions = computed(() => {
  const q = assignSearch.value.trim().toLowerCase()
  return store.farmers.filter(f => !q || f.fullName.toLowerCase().includes(q) || (f.farmerCode || '').toLowerCase().includes(q) || (f.phoneNumber || '').includes(q)).slice(0, 20)
})
async function assign() {
  if (!selectedFarmerId.value) { assignErr.value = 'Select a farmer.'; return }
  assignErr.value = ''
  try {
    await store.assignFeatureToFarmer(selectedFarmerId.value, {
      featureId: props.parcelId, plotNo: feature.value?.plotNo || props.parcelId,
      layerId: feature.value?.layerId || store.parcelsLayerId, isPrimary: store.featureFarmers.length === 0,
    })
    assignOk.value = true; showAssign.value = false; selectedFarmerId.value = ''; assignSearch.value = ''
    await store.fetchFeatureFarmers(props.parcelId)
    setTimeout(() => { assignOk.value = false }, 3000)
  } catch (err) { assignErr.value = err.message || 'Assignment failed.' }
}

async function load() {
  loading.value = true
  if (!store.parcelsLayerId) await store.resolveOrCreateParcelsLayer()
  if (!store.features.length) await store.fetchFeatures(store.parcelsLayerId)
  const [p, l] = await Promise.allSettled([
    farmerService.getParcel(props.parcelId),
    creditService.getPortfolio(null, 0, 1000),
    store.fetchFeatureFarmers(props.parcelId),
    store.farmers.length ? null : store.fetchFarmers({ size: 200 }),
  ])
  parcel.value = p.status === 'fulfilled' ? p.value : null
  loans.value = l.status === 'fulfilled' ? l.value.filter(x => x.parcelId === props.parcelId) : []
  loading.value = false
}
watch(() => props.parcelId, load)
onMounted(load)

const cycle = n => (n == null ? null : n === 0 ? 'Plant crop' : `Ratoon ${n}`)
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader>
      <template #title>{{ parcelId }} Field Details</template>
      <template #subtitle>{{ parcel?.parcelName || 'Cane field' }}<span v-if="parcel?.areaHectares"> · {{ parcel.areaHectares }} ha</span><span v-if="parcel?.subCounty"> · {{ parcel.subCounty }}</span></template>
      <button :class="BTN_OUTLINE" @click="router.push('/parcels')"><ArrowLeft class="h-4 w-4" /> Parcels</button>
      <button :class="BTN_PRIMARY" @click="router.push(`/verify-${encodeURIComponent(parcelId)}`)"><BadgeCheck class="h-4 w-4" /> Verify field</button>
    </UiPageHeader>

    <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.72fr)]">
      <div class="min-w-0 space-y-4 rounded-lg border border-slate-200 bg-white p-4">
        <UiTabs v-model="tab" :tabs="tabs" />

        <div v-if="loading" class="h-64 animate-pulse rounded-lg bg-slate-100" />

        <!-- Field -->
        <UiSectionCard v-else-if="tab === 'field'" title="Field details">
          <div class="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <UiReadField label="Plot No" :value="parcelId" />
            <UiReadField label="Field name" :value="parcel?.parcelName" />
            <UiReadField label="Primary farmer" :value="parcel?.farmerName" />
            <UiReadField label="Mapped area (ha)" :value="parcel?.areaHectares" />
            <UiReadField label="Variety" :value="parcel?.varietyName" />
            <UiReadField label="Crop cycle" :value="cycle(parcel?.ratoonCycleNumber)" />
            <UiReadField label="Planting / last cut" :value="parcel?.plantingDate ? fmtDate(parcel.plantingDate) : null" />
            <UiReadField label="Expected harvest" :value="parcel?.expectedHarvestDate ? fmtDate(parcel.expectedHarvestDate) : null" />
            <UiReadField label="Last delivery (t)" :value="parcel?.lastHarvestYieldTonnes" />
            <UiReadField label="Soil type" :value="parcel?.soilType" />
            <UiReadField label="Land tenure" :value="parcel?.landTenureType" />
            <UiReadField label="Irrigation" :value="parcel?.irrigationTypeName" />
            <UiReadField label="County" :value="parcel?.county" />
            <UiReadField label="Sub-county" :value="parcel?.subCounty" />
            <UiReadField label="Ward" :value="parcel?.ward" />
          </div>
        </UiSectionCard>

        <template v-else-if="tab === 'health'">
          <HealthTrendCard v-if="health" v-model="hIdx" v-model:mode="hMode" :months="hMonths" :harvests="health.harvests" />
          <UiSectionCard v-else title="Crop health"><p class="text-sm text-slate-600">Loading satellite passes…</p></UiSectionCard>
        </template>
        <ParcelCreditPanel v-else-if="tab === 'score'" :parcel-code="parcelId" section="score" />
        <ParcelCreditPanel v-else-if="tab === 'track'" :parcel-code="parcelId" section="track" />

        <!-- Farmers -->
        <UiSectionCard v-else-if="tab === 'farmers'" title="Assigned farmers">
          <template #actions>
            <button :class="BTN_OUTLINE" @click="showAssign = !showAssign"><UserPlus class="h-4 w-4" /> Assign farmer</button>
          </template>
          <div v-if="showAssign" class="mb-4 rounded-md border border-slate-200 bg-slate-50 p-3">
            <input v-model="assignSearch" placeholder="Search name, farmer no or phone" class="mb-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600" />
            <div class="mb-2 max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white">
              <button v-for="f in farmerOptions" :key="f.id" class="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50" :class="selectedFarmerId === f.id ? 'bg-brand-50 text-brand-900' : 'text-slate-700'" @click="selectedFarmerId = f.id">
                <span>{{ f.fullName }} <span class="text-xs text-slate-500">· {{ f.farmerCode }}</span></span>
                <CheckCircle v-if="selectedFarmerId === f.id" class="h-4 w-4 text-brand-700" />
              </button>
            </div>
            <p v-if="assignErr" class="mb-2 text-xs text-red-700">{{ assignErr }}</p>
            <div class="flex justify-end gap-2">
              <button :class="BTN_OUTLINE" @click="showAssign = false">Cancel</button>
              <button :class="BTN_PRIMARY" :disabled="!selectedFarmerId || store.isSaving" @click="assign">Assign</button>
            </div>
          </div>
          <p v-if="assignOk" class="mb-3 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">Farmer assigned.</p>
          <p v-if="!store.featureFarmers.length" class="py-8 text-center text-sm text-slate-500">No farmers assigned to this field yet.</p>
          <div v-else class="overflow-hidden rounded-lg border border-slate-200">
            <table class="w-full text-sm">
              <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                <tr><th class="px-4 py-3 text-left">Name</th><th class="px-4 py-3 text-left">Farmer No</th><th class="px-4 py-3 text-left">Phone number</th><th class="px-4 py-3 text-left">Role</th><th class="px-4 py-3 text-right">Options</th></tr>
              </thead>
              <tbody>
                <tr v-for="a in store.featureFarmers" :key="a.id" class="border-t border-slate-100 text-slate-700">
                  <td class="px-4 py-3 font-medium text-slate-900">{{ a.farmerName }}</td>
                  <td class="px-4 py-3">{{ a.farmerCode }}</td>
                  <td class="px-4 py-3 tabular-nums">{{ a.farmerPhone }}</td>
                  <td class="px-4 py-3"><UiStatusPill :tone="a.isPrimary ? 'green' : 'slate'" :label="a.isPrimary ? 'Primary' : 'Secondary'" /></td>
                  <td class="px-4 py-3 text-right"><UiRowOptions :items="[{ label: 'View farmer', icon: Eye, onClick: () => router.push(`/farmer-${a.farmerId}`) }]" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </UiSectionCard>

        <!-- Loans -->
        <UiSectionCard v-else-if="tab === 'loans'" title="Loans on this field">
          <p v-if="!loans.length" class="py-8 text-center text-sm text-slate-500">No loans on this field.</p>
          <div v-else class="overflow-hidden rounded-lg border border-slate-200">
            <table class="w-full text-sm">
              <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                <tr><th class="px-4 py-3 text-left">Applied</th><th class="px-4 py-3 text-left">Product</th><th class="px-4 py-3 text-right">Amount (KES)</th><th class="px-4 py-3 text-left">Status</th><th class="px-4 py-3 text-right">Options</th></tr>
              </thead>
              <tbody>
                <tr v-for="l in loans" :key="l.id" class="border-t border-slate-100 text-slate-700 hover:bg-slate-50">
                  <td class="px-4 py-3 tabular-nums">{{ fmtDate(l.submittedAt) }}</td>
                  <td class="px-4 py-3">{{ l.loanProductName }}</td>
                  <td class="px-4 py-3 text-right tabular-nums">{{ Math.round(l.approvedAmountKes ?? l.requestedAmountKes).toLocaleString('en-KE') }}</td>
                  <td class="px-4 py-3"><UiStatusPill :status="l.status" :label="l.status === 'REJECTED' ? 'Declined' : undefined" /></td>
                  <td class="px-4 py-3 text-right" @click.stop><UiRowOptions :items="[{ label: 'View loan', icon: Eye, onClick: () => router.push(`/loan-${l.id}`) }]" /></td>
                </tr>
              </tbody>
            </table>
          </div>
        </UiSectionCard>
      </div>

      <div class="xl:sticky xl:top-[76px] xl:h-[calc(100vh-215px)]">
        <FieldHealthMap v-if="tab === 'health' && health" :parcel-code="parcelId" :months="hMonths" :seed="health.seed" v-model:index="hIdx" :mode="hMode" />
        <ParcelMiniMap v-else :parcel-code="parcelId" />
      </div>
    </div>
  </div>
</template>
