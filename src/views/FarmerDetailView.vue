<script setup>
// One farmer as a record: profile, fields (with MiwaScore and limit) and loans; the selected field on a map.
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Plus, Eye, BadgeDollarSign, History, MapPin, BadgeCheck } from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'
import { farmerService } from '@/services/farmerService'
import { creditService } from '@/services/creditService'
import { fmtDate, bandOf } from '@/utils/format.js'
import RegisterParcelModal from '@/components/farmers/RegisterParcelModal.vue'
import ApplyLoanModal from '@/components/farmers/ApplyLoanModal.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSectionCard from '@/components/ui/UiSectionCard.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import ParcelMiniMap from '@/components/ui/ParcelMiniMap.vue'
import { BTN_PRIMARY, BTN_OUTLINE, TONE } from '@/components/ui/styles.js'

const route = useRoute()
const router = useRouter()
const store = useFarmerStore()

const farmerId = computed(() => route.params.farmerId)
const farmer = computed(() => store.selectedFarmer)
const parcels = computed(() => store.farmerParcels)
const scores = ref({})
const loans = ref([])
const selected = ref(null)
const tab = ref(route.query.tab || 'profile')
const showAddParcel = ref(false)
const loanTarget = ref(null)

const tabs = computed(() => [
  { label: 'Profile', value: 'profile' },
  { label: 'Fields', value: 'fields', count: parcels.value.length },
  { label: 'Loans', value: 'loans', count: loans.value.length },
])

async function load() {
  await store.fetchFarmer(farmerId.value)
  await store.fetchFarmerParcels(farmerId.value)
  selected.value = parcels.value[0]?.parcelCode ?? null
  const [s, l] = await Promise.all([
    Promise.allSettled(parcels.value.map(p => farmerService.getParcelLatestScore(p.parcelCode))),
    creditService.getPortfolio(null, 0, 1000).catch(() => []),
  ])
  s.forEach((r, i) => { scores.value[parcels.value[i].parcelCode] = r.status === 'fulfilled' ? r.value : null })
  loans.value = l.filter(x => x.farmerId === farmerId.value)
}
onMounted(load)

function fieldOptions(p) {
  return [
    { label: 'Verify field', icon: BadgeCheck, onClick: () => router.push(`/verify-${encodeURIComponent(p.parcelCode)}`) },
    { label: 'View field', icon: Eye, onClick: () => router.push(`/parcel-${encodeURIComponent(p.parcelCode)}`) },
    { label: 'Show on map', icon: MapPin, onClick: () => { selected.value = p.parcelCode } },
    { label: 'Track record', icon: History, onClick: () => router.push({ path: `/parcel-${encodeURIComponent(p.parcelCode)}`, query: { tab: 'track' } }) },
    { label: 'Apply for loan', icon: BadgeDollarSign, onClick: () => { loanTarget.value = { parcel: p, score: scores.value[p.parcelCode] } }, hidden: !scores.value[p.parcelCode] },
  ]
}
const scoreTone = s => TONE[{ LOW: 'green', MEDIUM: 'amber', HIGH: 'red' }[bandOf(s)] || 'slate']
const cycle = n => (n == null ? '—' : n === 0 ? 'Plant crop' : `Ratoon ${n}`)
async function onParcelCreated() { showAddParcel.value = false; await load() }
async function onLoanSubmitted() { loanTarget.value = null }
</script>

<template>
  <div class="space-y-4">
    <div v-if="store.isLoading && !farmer" class="h-16 animate-pulse rounded-lg bg-white" />

    <template v-else-if="farmer">
      <UiPageHeader>
        <template #title>{{ farmer.fullName }}</template>
        <template #subtitle>{{ farmer.farmerCode }} · {{ [farmer.village, farmer.subCounty, farmer.county].filter(Boolean).join(', ') }}</template>
        <UiStatusPill :tone="farmer.isActive ? 'green' : 'slate'" :label="farmer.isActive ? 'Active' : 'Inactive'" class="mr-1" />
        <button :class="BTN_OUTLINE" @click="router.push('/farmers')"><ArrowLeft class="h-4 w-4" /> Farmers</button>
        <button :class="BTN_PRIMARY" @click="showAddParcel = true"><Plus class="h-4 w-4" /> Add Field</button>
      </UiPageHeader>

      <div class="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.72fr)]">
        <div class="min-w-0 space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <UiTabs v-model="tab" :tabs="tabs" />

          <template v-if="tab === 'profile'">
            <UiSectionCard title="Personal details">
              <div class="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                <UiReadField label="Full name" :value="farmer.fullName" />
                <UiReadField label="Farmer No" :value="farmer.farmerCode" />
                <UiReadField label="ID number" :value="farmer.nationalId" />
                <UiReadField label="Gender" :value="farmer.gender ? farmer.gender.charAt(0) + farmer.gender.slice(1).toLowerCase() : null" />
                <UiReadField label="Date of birth" :value="farmer.dateOfBirth ? fmtDate(farmer.dateOfBirth) : null" />
                <UiReadField label="KRA PIN" :value="farmer.kraPin" />
                <UiReadField label="Phone number" :value="farmer.phoneNumber" />
                <UiReadField label="M-Pesa number" :value="farmer.mpesaNumber" />
                <UiReadField label="Email" :value="farmer.email" />
              </div>
            </UiSectionCard>
            <UiSectionCard title="Location and banking">
              <div class="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                <UiReadField label="County" :value="farmer.county" />
                <UiReadField label="Sub-county" :value="farmer.subCounty" />
                <UiReadField label="Ward" :value="farmer.ward" />
                <UiReadField label="Village" :value="farmer.village" />
                <UiReadField label="Bank" :value="farmer.bankName" />
                <UiReadField label="Account number" :value="farmer.accountNumber" />
              </div>
            </UiSectionCard>
            <UiSectionCard title="Cane record">
              <div class="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                <UiReadField label="Fields registered" :value="farmer.featureCount" />
                <UiReadField label="Past deliveries" :value="farmer.totalHarvests" />
                <UiReadField label="Cane delivered (t)" :value="farmer.totalYieldTonnes" />
                <UiReadField label="Registered on" :value="fmtDate(farmer.dateCreated)" />
              </div>
            </UiSectionCard>
          </template>

          <UiSectionCard v-else-if="tab === 'fields'" title="Fields">
            <p v-if="!parcels.length" class="py-8 text-center text-sm text-slate-500">No fields registered. Use Add Field to map the first one.</p>
            <div v-else class="overflow-x-auto rounded-lg border border-slate-200">
              <table class="w-full text-sm">
                <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                  <tr>
                    <th class="px-4 py-3 text-left">Plot No</th><th class="px-4 py-3 text-right">Area (ha)</th>
                    <th class="px-4 py-3 text-right">MiwaScore</th><th class="px-4 py-3 text-right">CHS</th>
                    <th class="px-4 py-3 text-right">Limit (KES)</th><th class="px-4 py-3 text-right">Options</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="p in parcels" :key="p.id" class="border-t border-slate-100 text-slate-700 hover:bg-slate-50">
                    <td class="whitespace-nowrap px-4 py-3">
                      <p class="font-medium text-slate-900">{{ p.parcelCode }}</p>
                      <p class="text-xs text-slate-500">{{ p.varietyName }} · {{ cycle(p.ratoonCycleNumber) }}</p>
                    </td>
                    <td class="px-4 py-3 text-right tabular-nums">{{ p.areaHectares }}</td>
                    <td class="px-4 py-3 text-right">
                      <span v-if="scores[p.parcelCode]" class="inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums" :class="scoreTone(scores[p.parcelCode].compositeScore)">{{ scores[p.parcelCode].compositeScore?.toFixed(1) }}</span>
                      <span v-else class="text-xs text-slate-400">Pending</span>
                    </td>
                    <td class="px-4 py-3 text-right tabular-nums">{{ scores[p.parcelCode]?.cropHealthScore?.toFixed(0) ?? '—' }}</td>
                    <td class="px-4 py-3 text-right tabular-nums">{{ scores[p.parcelCode]?.loanCeilingKes != null ? Math.round(scores[p.parcelCode].loanCeilingKes).toLocaleString('en-KE') : '—' }}</td>
                    <td class="px-4 py-3 text-right" @click.stop><UiRowOptions :items="fieldOptions(p)" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
            
          </UiSectionCard>

          <UiSectionCard v-else-if="tab === 'loans'" title="Loans">
            <p v-if="!loans.length" class="py-8 text-center text-sm text-slate-500">No loans yet. Apply from the Fields tab.</p>
            <div v-else class="overflow-x-auto rounded-lg border border-slate-200">
              <table class="w-full text-sm">
                <thead class="bg-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-700">
                  <tr><th class="px-4 py-3 text-left">Field</th><th class="px-4 py-3 text-left">Product</th><th class="px-4 py-3 text-right">Amount (KES)</th><th class="px-4 py-3 text-left">Applied</th><th class="px-4 py-3 text-left">Status</th><th class="px-4 py-3 text-right">Options</th></tr>
                </thead>
                <tbody>
                  <tr v-for="l in loans" :key="l.id" class="border-t border-slate-100 text-slate-700 hover:bg-slate-50">
                    <td class="px-4 py-3 font-medium text-slate-900">{{ l.parcelId }}</td>
                    <td class="whitespace-nowrap px-4 py-3">{{ l.loanProductName }}</td>
                    <td class="px-4 py-3 text-right tabular-nums">{{ Math.round(l.approvedAmountKes ?? l.requestedAmountKes).toLocaleString('en-KE') }}</td>
                    <td class="whitespace-nowrap px-4 py-3 tabular-nums">{{ fmtDate(l.submittedAt) }}</td>
                    <td class="px-4 py-3"><UiStatusPill :status="l.status" :label="l.status === 'REJECTED' ? 'Declined' : undefined" /></td>
                    <td class="px-4 py-3 text-right" @click.stop><UiRowOptions :items="[{ label: 'View loan', icon: Eye, onClick: () => router.push(`/loan-${l.id}`) }]" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UiSectionCard>
        </div>

        <div class="xl:sticky xl:top-[76px] xl:h-[calc(100vh-110px)]">
          <ParcelMiniMap v-if="selected" :parcel-code="selected" />
          <div v-else class="grid h-full min-h-[360px] place-items-center rounded-lg border border-slate-200 bg-white text-sm text-slate-500">No field mapped yet</div>
        </div>
      </div>
    </template>

    <RegisterParcelModal v-if="showAddParcel" :farmer-id="farmerId" @close="showAddParcel = false" @created="onParcelCreated" />
    <ApplyLoanModal v-if="loanTarget" :parcel="loanTarget.parcel" :score="loanTarget.score" @close="loanTarget = null" @submitted="onLoanSubmitted" />
  </div>
</template>
