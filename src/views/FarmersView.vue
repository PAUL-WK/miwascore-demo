<script setup>
import { ref, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { UserPlus, UploadCloud, Eye, MapPin, Banknote } from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'
import { fmtDate } from '@/utils/format.js'
import RegisterFarmerModal from '@/components/farmers/RegisterFarmerModal.vue'
import ImportFarmersModal from '@/components/farmers/ImportFarmersModal.vue'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import { BTN_PRIMARY } from '@/components/ui/styles.js'

const router = useRouter()
const store = useFarmerStore()

const page = ref(0)
const size = ref(10)
const search = ref('')
const showRegister = ref(false)
const showImport = ref(false)

const columns = [
  { key: 'fullName', label: 'Name' },
  { key: 'farmerCode', label: 'Farmer No' },
  { key: 'featureCount', label: 'Fields', align: 'right' },
  { key: 'nationalId', label: 'ID number' },
  { key: 'phoneNumber', label: 'Phone number' },
  { key: 'location', label: 'Location' },
  { key: 'totalHarvests', label: 'Deliveries', align: 'right' },
  { key: 'dateCreated', label: 'Registered' },
  { key: 'isActive', label: 'Status' },
  { key: 'options', label: 'Options', align: 'right' },
]
const options = f => [
  { label: 'View profile', icon: Eye, onClick: () => router.push(`/farmer-${f.id}`) },
  { label: 'Fields', icon: MapPin, onClick: () => router.push({ path: `/farmer-${f.id}`, query: { tab: 'fields' } }) },
  { label: 'Loans', icon: Banknote, onClick: () => router.push({ path: `/farmer-${f.id}`, query: { tab: 'loans' } }) },
]

async function load() { await store.fetchFarmers({ page: page.value, size: size.value, search: search.value }) }
let t = null
watch(search, () => { clearTimeout(t); t = setTimeout(() => { page.value = 0; load() }, 350) })
watch([page, size], load)
onMounted(load)

function onFarmerCreated(farmer) { showRegister.value = false; router.push(`/farmer-${farmer.id}`) }
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader title="Farmers" subtitle="List view of farmers">
      <button :class="BTN_PRIMARY" @click="showRegister = true"><UserPlus class="h-4 w-4" /> Add Farmer</button>
    </UiPageHeader>

    <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
      <UiSearch v-model="search" placeholder="Search name, farmer no or phone" />
      <button :class="BTN_PRIMARY" @click="showImport = true"><UploadCloud class="h-4 w-4" /> Import</button>
    </div>

    <UiDataTable
      :columns="columns" :rows="store.farmers" :loading="store.isLoading" server
      :total="store.totalElements" v-model:page="page" v-model:size="size" empty-text="No farmers found."
    >
      <template #cell-fullName="{ row }"><span class="whitespace-nowrap font-medium text-slate-900">{{ row.fullName }}</span></template>
      <template #cell-farmerCode="{ row }"><span class="whitespace-nowrap">{{ row.farmerCode }}</span></template>
      <template #cell-featureCount="{ row }"><span class="tabular-nums">{{ row.featureCount }}</span></template>
      <template #cell-nationalId="{ row }"><span class="tabular-nums">{{ row.nationalId || '—' }}</span></template>
      <template #cell-phoneNumber="{ row }"><span class="whitespace-nowrap tabular-nums">{{ row.phoneNumber || '—' }}</span></template>
      <template #cell-location="{ row }"><span class="whitespace-nowrap">{{ [row.village, row.subCounty].filter(Boolean).join(', ') || row.county || '—' }}</span></template>
      <template #cell-totalHarvests="{ row }"><span class="tabular-nums">{{ row.totalHarvests }}</span></template>
      <template #cell-dateCreated="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.dateCreated) }}</span></template>
      <template #cell-isActive="{ row }"><UiStatusPill :tone="row.isActive ? 'green' : 'slate'" :label="row.isActive ? 'Active' : 'Inactive'" /></template>
      <template #cell-options="{ row }"><UiRowOptions labelled :items="options(row)" /></template>
    </UiDataTable>

    <RegisterFarmerModal v-if="showRegister" @close="showRegister = false" @created="onFarmerCreated" />
    <ImportFarmersModal v-if="showImport" @close="showImport = false" @imported="() => { showImport = false; load() }" />
  </div>
</template>
