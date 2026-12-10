<script setup>
// Farmer register: farmers imported from CSV, and parcels (by PlotNo) with the farmers attached to them
import { ref, computed, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { Upload, Eye, Trash2, LogOut, BadgeDollarSign, LineChart } from 'lucide-vue-next'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiSearch from '@/components/ui/UiSearch.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import SupabaseGate from '@/components/satellite/SupabaseGate.vue'
import ImportFarmersModal from '@/components/register/ImportFarmersModal.vue'
import NewLoanModal from '@/components/register/NewLoanModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { registerService } from '@/services/registerService.js'
import { CONFIDENCE_TONE, STAGE_TONE } from '@/utils/satelliteIndices.js'
import { kes } from '@/utils/format.js'

const router = useRouter()
const route = useRoute()
const gate = ref(null)

const tab = ref(route.query.tab === 'parcels' ? 'parcels' : 'farmers')
const farmers = ref([]), parcels = ref([]), loading = ref(false), err = ref('')
const search = ref(''), unattached = ref(false)
const showImport = ref(false), loanFor = ref(null)

async function load() {
  loading.value = true; err.value = ''
  try { ;[farmers.value, parcels.value] = await Promise.all([registerService.farmers(), registerService.parcels()]) }
  catch (e) { err.value = e.message }
  finally { loading.value = false }
}
watch(tab, t => router.replace({ query: t === 'parcels' ? { tab: 'parcels' } : {} }))

const tabs = computed(() => [
  { label: 'Farmers', value: 'farmers', count: farmers.value.length },
  { label: 'Parcels', value: 'parcels', count: parcels.value.length },
])
const q = computed(() => search.value.trim().toLowerCase())
const farmerRows = computed(() => farmers.value.filter(f => !q.value ||
  [f.full_name, f.farmer_no, f.id_number, f.phone, ...(f.plot_nos || [])].join(' ').toLowerCase().includes(q.value)))
const parcelRows = computed(() => parcels.value
  .filter(p => !unattached.value || !p.farmers.length)
  .filter(p => !q.value || [p.plot_no, p.field_code, p.layer_name, ...p.farmers.map(f => f.full_name)].join(' ').toLowerCase().includes(q.value)))
const noFarmer = computed(() => parcels.value.filter(p => !p.farmers.length).length)

const farmerColumns = [
  { key: 'farmer_no', label: 'Farmer No', sortable: true },
  { key: 'full_name', label: 'Name', sortable: true },
  { key: 'id_number', label: 'ID number', sortable: true },
  { key: 'phone', label: 'Contact' },
  { key: 'plot_nos', label: 'Parcels', sortable: true, sortValue: r => r.parcel_count },
  { key: 'total_area_ha', label: 'Area (ha)', sortable: true, align: 'right', sortValue: r => Number(r.total_area_ha) },
  { key: 'loan_count', label: 'Loans', sortable: true, align: 'right' },
  { key: 'outstanding_kes', label: 'Outstanding', sortable: true, align: 'right', sortValue: r => Number(r.outstanding_kes) },
  { key: 'options', label: 'Options', align: 'right' },
]
const parcelColumns = [
  { key: 'plot_no', label: 'PlotNo', sortable: true },
  { key: 'field_code', label: 'Field ID', sortable: true },
  { key: 'layer_name', label: 'Layer', sortable: true },
  { key: 'area_ha', label: 'Area (ha)', sortable: true, align: 'right', sortValue: r => Number(r.area_ha) },
  { key: 'farmers', label: 'Farmers', sortable: true, sortValue: r => r.farmers[0]?.full_name || '' },
  { key: 'stage', label: 'Stage', sortable: true },
  { key: 'cane_confidence', label: 'Cane confidence', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]

async function act(fn, ...a) {
  try { await fn(...a); await load() } catch (e) { err.value = e.message }
}
const farmerOptions = f => [
  { label: 'View', icon: Eye, onClick: () => router.push(`/register-farmer-${f.id}`) },
  { label: 'New loan', icon: BadgeDollarSign, hidden: !f.parcel_count, onClick: () => { loanFor.value = f.id } },
  { label: 'Delete', icon: Trash2, danger: true, hidden: f.loan_count > 0,
    onClick: () => confirm(`Delete ${f.full_name} (${f.farmer_no})? Their parcels stay; only the links are removed.`) && act(registerService.deleteFarmer, f.id) },
]
const parcelOptions = p => [
  { label: 'View farmer', icon: Eye, hidden: !p.farmers.length, onClick: () => router.push(`/register-farmer-${p.farmers[0].farmer_id}`) },
  { label: 'Satellite trend', icon: LineChart, hidden: !p.status_run_id,
    onClick: () => router.push({ path: `/satellite-run-${p.status_run_id}`, query: { field: p.gid, tab: 'trend' } }) },
]
function onImported() { load() }
function onLoan(l) { loanFor.value = null; router.push(`/register-loan-${l.id}`) }
const numFmt = v => Number(v || 0).toFixed(2)
</script>

<template>
  <div class="space-y-4">
    <SupabaseGate ref="gate" @ready="load">
      <template #default>
        <UiPageHeader title="Farmer Register" subtitle="Farmers and the parcels they hold, linked by PlotNo">
          <button :class="BTN_PRIMARY" @click="showImport = true"><Upload class="h-4 w-4" /> Import farmers</button>
          <button :class="BTN_OUTLINE" title="Sign out of Supabase" @click="gate?.signOut()"><LogOut class="h-4 w-4" /></button>
        </UiPageHeader>

        <div class="rounded-lg border border-slate-200 bg-white">
          <div class="px-4 pt-2"><UiTabs v-model="tab" :tabs="tabs" /></div>
          <div class="flex flex-wrap items-center justify-between gap-3 p-4">
            <UiSearch v-model="search" :placeholder="tab === 'farmers' ? 'Search name, ID number, phone or PlotNo' : 'Search PlotNo, field, layer or farmer'" />
            <label v-if="tab === 'parcels'" class="flex items-center gap-2 text-sm text-slate-700">
              <input v-model="unattached" type="checkbox" /> Only parcels without a farmer ({{ noFarmer }})
            </label>
          </div>
        </div>
        <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>

        <UiDataTable v-if="tab === 'farmers'" :columns="farmerColumns" :rows="farmerRows" row-key="id" :loading="loading"
          :default-sort="{ key: 'farmer_no', dir: 'asc' }" empty-text="No farmers yet. Use Import farmers.">
          <template #cell-farmer_no="{ row }"><span class="whitespace-nowrap font-mono text-xs">{{ row.farmer_no }}</span></template>
          <template #cell-full_name="{ row }"><span class="whitespace-nowrap font-medium text-slate-900">{{ row.full_name }}</span></template>
          <template #cell-id_number="{ row }"><span class="whitespace-nowrap">{{ row.id_number || '—' }}</span></template>
          <template #cell-phone="{ row }"><span class="whitespace-nowrap">{{ row.phone || '—' }}</span></template>
          <template #cell-plot_nos="{ row }">
            <span v-if="!row.parcel_count" class="text-slate-400">None</span>
            <span v-else class="font-mono text-xs">{{ row.plot_nos.slice(0, 3).join(', ') }}<span v-if="row.parcel_count > 3" class="text-slate-500"> +{{ row.parcel_count - 3 }}</span></span>
          </template>
          <template #cell-total_area_ha="{ row }"><span class="tabular-nums">{{ numFmt(row.total_area_ha) }}</span></template>
          <template #cell-loan_count="{ row }"><span class="tabular-nums">{{ row.loan_count }}</span></template>
          <template #cell-outstanding_kes="{ row }"><span class="tabular-nums">{{ Number(row.outstanding_kes) ? kes(row.outstanding_kes) : '—' }}</span></template>
          <template #cell-options="{ row }"><UiRowOptions labelled :items="farmerOptions(row)" /></template>
        </UiDataTable>

        <UiDataTable v-else :columns="parcelColumns" :rows="parcelRows" row-key="plot_no" :loading="loading"
          :default-sort="{ key: 'plot_no', dir: 'asc' }" empty-text="No parcels. Parcels come from the layers uploaded on Satellite Indices.">
          <template #cell-plot_no="{ row }"><span class="whitespace-nowrap font-mono text-xs font-medium text-slate-900">{{ row.plot_no }}</span></template>
          <template #cell-field_code="{ row }"><span class="whitespace-nowrap">{{ row.field_code || '—' }}</span></template>
          <template #cell-layer_name="{ row }"><span class="whitespace-nowrap">{{ row.layer_name }}</span></template>
          <template #cell-area_ha="{ row }"><span class="tabular-nums">{{ numFmt(row.area_ha) }}</span></template>
          <template #cell-farmers="{ row }">
            <span v-if="!row.farmers.length" class="text-slate-400">No farmer</span>
            <span v-else class="whitespace-nowrap">{{ row.farmers.map(f => f.full_name).join(', ') }}</span>
          </template>
          <template #cell-stage="{ row }"><UiStatusPill v-if="row.stage" :tone="STAGE_TONE[row.stage]" :label="row.stage" /><span v-else class="text-slate-400">No run yet</span></template>
          <template #cell-cane_confidence="{ row }"><UiStatusPill v-if="row.cane_confidence" :tone="CONFIDENCE_TONE[row.cane_confidence]" :label="row.cane_confidence" /><span v-else class="text-slate-400">—</span></template>
          <template #cell-options="{ row }"><UiRowOptions labelled :items="parcelOptions(row)" /></template>
        </UiDataTable>

        <ImportFarmersModal v-if="showImport" @close="showImport = false" @imported="onImported" />
        <NewLoanModal v-if="loanFor" :farmer-id="loanFor" @close="loanFor = null" @created="onLoan" />
      </template>
    </SupabaseGate>
  </div>
</template>
