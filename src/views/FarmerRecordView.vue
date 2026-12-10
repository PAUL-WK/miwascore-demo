<script setup>
// One farmer: details, the parcels they hold (with the latest satellite result) and their loans
import { ref, computed, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ArrowLeft, Pencil, Plus, Eye, LineChart, Unlink } from 'lucide-vue-next'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import UiModal from '@/components/ui/UiModal.vue'
import SupabaseGate from '@/components/satellite/SupabaseGate.vue'
import NewLoanModal from '@/components/register/NewLoanModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { registerService } from '@/services/registerService.js'
import { CONFIDENCE_TONE, STAGE_TONE, DATE_CHECK_TONE } from '@/utils/satelliteIndices.js'
import { kes, fmtDate, fmtDateTime } from '@/utils/format.js'

const props = defineProps({ farmerId: { type: String, required: true } })
const router = useRouter()
const route = useRoute()

const tab = ref(['parcels', 'loans'].includes(route.query.tab) ? route.query.tab : 'details')
const farmer = ref(null), parcels = ref([]), loans = ref([]), err = ref(''), loading = ref(true)
const showLoan = ref(false), editing = ref(null), savingEdit = ref(false)

async function load() {
  loading.value = true; err.value = ''
  try {
    farmer.value = await registerService.farmer(props.farmerId)
    ;[parcels.value, loans.value] = await Promise.all([registerService.parcelsOf(farmer.value.plot_nos), registerService.loans(props.farmerId)])
  } catch (e) { err.value = e.message }
  finally { loading.value = false }
}
watch(() => props.farmerId, load)
watch(tab, t => router.replace({ query: t === 'details' ? {} : { tab: t } }))

const tabs = computed(() => [
  { label: 'Details', value: 'details' },
  { label: 'Parcels', value: 'parcels', count: parcels.value.length },
  { label: 'Loans', value: 'loans', count: loans.value.length },
])
const mine = p => p.farmers.find(f => f.farmer_id === props.farmerId) || {}
const inLoan = computed(() => new Set(loans.value.filter(l => !['REJECTED', 'CLOSED'].includes(l.status)).flatMap(l => l.plot_nos)))
const attrs = computed(() => Object.entries(farmer.value?.attributes || {}))

const parcelColumns = [
  { key: 'plot_no', label: 'PlotNo', sortable: true },
  { key: 'field_code', label: 'Field ID', sortable: true },
  { key: 'role', label: 'Role', sortable: true, sortValue: r => mine(r).role },
  { key: 'area_ha', label: 'Area (ha)', sortable: true, align: 'right', sortValue: r => Number(r.area_ha) },
  { key: 'others', label: 'Also held by' },
  { key: 'stage', label: 'Stage', sortable: true },
  { key: 'date_check', label: 'Date check', sortable: true },
  { key: 'cane_confidence', label: 'Cane confidence', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]
const loanColumns = [
  { key: 'loan_no', label: 'Loan No', sortable: true },
  { key: 'amount_kes', label: 'Amount', sortable: true, align: 'right', sortValue: r => Number(r.amount_kes) },
  { key: 'purpose', label: 'Purpose' },
  { key: 'plot_nos', label: 'Parcels' },
  { key: 'applied_on', label: 'Applied', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]
const parcelOptions = p => [
  { label: 'Satellite trend', icon: LineChart, hidden: !p.status_run_id,
    onClick: () => router.push({ path: `/satellite-run-${p.status_run_id}`, query: { field: p.gid, tab: 'trend' } }) },
  { label: 'Remove from farmer', icon: Unlink, danger: true, hidden: inLoan.value.has(p.plot_no), onClick: () => unlink(p) },
]
const loanOptions = l => [{ label: 'View', icon: Eye, onClick: () => router.push(`/register-loan-${l.id}`) }]

async function unlink(p) {
  if (!confirm(`Remove parcel ${p.plot_no} from ${farmer.value.full_name}?`)) return
  try { await registerService.unlinkParcel(props.farmerId, p.plot_no); await load() } catch (e) { err.value = e.message }
}
function startEdit() {
  const f = farmer.value
  editing.value = { full_name: f.full_name, id_number: f.id_number || '', phone: f.phone || '' }
}
async function saveEdit() {
  const e = editing.value
  if (!e.full_name.trim()) return (err.value = 'Name is required.')
  savingEdit.value = true
  try {
    await registerService.updateFarmer(props.farmerId, { full_name: e.full_name.trim(), id_number: e.id_number.trim() || null, phone: e.phone.trim() || null })
    editing.value = null; await load()
  } catch (x) { err.value = x.message.includes('duplicate') ? 'Another farmer already has this ID number.' : x.message }
  finally { savingEdit.value = false }
}
function onLoan(l) { showLoan.value = false; router.push(`/register-loan-${l.id}`) }
const num = v => Number(v || 0).toFixed(2)
const inCls = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600'
</script>

<template>
  <div class="space-y-4">
    <SupabaseGate @ready="load">
      <template #default>
        <UiPageHeader>
          <template #title>
            <button class="mr-2 inline-flex align-middle text-slate-500 hover:text-brand-700" title="Back to farmers" @click="router.push('/register')"><ArrowLeft class="h-5 w-5" /></button>
            {{ farmer?.full_name ?? '…' }}
          </template>
          <template #subtitle><template v-if="farmer">{{ farmer.farmer_no }}<template v-if="farmer.id_number"> · ID {{ farmer.id_number }}</template> · {{ farmer.parcel_count }} parcel{{ farmer.parcel_count === 1 ? '' : 's' }}, {{ num(farmer.total_area_ha) }} ha</template></template>
          <template v-if="farmer">
            <button :class="BTN_OUTLINE" @click="startEdit"><Pencil class="h-4 w-4" /> Edit</button>
            <button :class="BTN_PRIMARY" :disabled="!parcels.length" @click="showLoan = true"><Plus class="h-4 w-4" /> New loan</button>
          </template>
        </UiPageHeader>
        <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>

        <div v-if="farmer" class="rounded-lg border border-slate-200 bg-white">
          <div class="px-4 pt-2"><UiTabs v-model="tab" :tabs="tabs" /></div>

          <div v-if="tab === 'details'" class="space-y-5 p-4">
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <UiReadField label="Farmer No" :value="farmer.farmer_no" />
              <UiReadField label="Name" :value="farmer.full_name" />
              <UiReadField label="ID number" :value="farmer.id_number" />
              <UiReadField label="Contact" :value="farmer.phone" />
              <UiReadField label="Parcels" :value="farmer.parcel_count" />
              <UiReadField label="Total area (ha)" :value="num(farmer.total_area_ha)" />
              <UiReadField label="Loans" :value="farmer.loan_count" />
              <UiReadField label="Outstanding" :value="Number(farmer.outstanding_kes) ? kes(farmer.outstanding_kes) : 'None'" />
              <UiReadField label="Added" :value="fmtDateTime(farmer.created_at)" />
              <UiReadField label="Last updated" :value="fmtDateTime(farmer.updated_at)" />
            </div>
            <div v-if="attrs.length">
              <h3 class="mb-3 text-[15px] font-medium text-brand-700">Other details from the import</h3>
              <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <UiReadField v-for="[k, v] in attrs" :key="k" :label="k" :value="v" />
              </div>
            </div>
          </div>

          <div v-else-if="tab === 'parcels'" class="p-4">
            <UiDataTable :columns="parcelColumns" :rows="parcels" row-key="plot_no" :loading="loading" :default-sort="{ key: 'plot_no', dir: 'asc' }"
              empty-text="No parcels. Import farmers with a PlotNo column to attach parcels.">
              <template #cell-plot_no="{ row }"><span class="whitespace-nowrap font-mono text-xs font-medium text-slate-900">{{ row.plot_no }}</span></template>
              <template #cell-field_code="{ row }">{{ row.field_code || '—' }}</template>
              <template #cell-role="{ row }"><span class="whitespace-nowrap capitalize">{{ mine(row).role }}<template v-if="mine(row).share_pct"> ({{ Number(mine(row).share_pct) }}%)</template></span></template>
              <template #cell-area_ha="{ row }"><span class="tabular-nums">{{ num(row.area_ha) }}</span></template>
              <template #cell-others="{ row }">
                <span v-if="row.farmers.length < 2" class="text-slate-400">—</span>
                <span v-else class="whitespace-nowrap">{{ row.farmers.filter(f => f.farmer_id !== farmerId).map(f => f.full_name).join(', ') }}</span>
              </template>
              <template #cell-stage="{ row }"><UiStatusPill v-if="row.stage" :tone="STAGE_TONE[row.stage]" :label="row.stage" /><span v-else class="text-slate-400">No run yet</span></template>
              <template #cell-date_check="{ row }"><UiStatusPill v-if="row.date_check" :tone="DATE_CHECK_TONE[row.date_check]" :label="row.date_check" /><span v-else class="text-slate-400">—</span></template>
              <template #cell-cane_confidence="{ row }"><UiStatusPill v-if="row.cane_confidence" :tone="CONFIDENCE_TONE[row.cane_confidence]" :label="row.cane_confidence" /><span v-else class="text-slate-400">—</span></template>
              <template #cell-options="{ row }"><UiRowOptions labelled :items="parcelOptions(row)" /></template>
            </UiDataTable>
          </div>

          <div v-else class="p-4">
            <UiDataTable :columns="loanColumns" :rows="loans" row-key="id" :loading="loading" :default-sort="{ key: 'loan_no', dir: 'desc' }" empty-text="No loans yet.">
              <template #cell-loan_no="{ row }"><span class="whitespace-nowrap font-mono text-xs font-medium text-slate-900">{{ row.loan_no }}</span></template>
              <template #cell-amount_kes="{ row }"><span class="tabular-nums">{{ kes(row.amount_kes) }}</span></template>
              <template #cell-purpose="{ row }">{{ row.purpose || '—' }}</template>
              <template #cell-plot_nos="{ row }"><span class="font-mono text-xs">{{ row.plot_nos.join(', ') }}</span></template>
              <template #cell-applied_on="{ row }"><span class="whitespace-nowrap tabular-nums">{{ fmtDate(row.applied_on) }}</span></template>
              <template #cell-status="{ row }"><UiStatusPill :status="row.status" /></template>
              <template #cell-options="{ row }"><UiRowOptions labelled :items="loanOptions(row)" /></template>
            </UiDataTable>
          </div>
        </div>

        <NewLoanModal v-if="showLoan" :farmer-id="farmerId" @close="showLoan = false" @created="onLoan" />
        <UiModal v-if="editing" title="Edit farmer" @close="editing = null">
          <div class="space-y-3 text-sm">
            <label class="block text-slate-600">Name<input v-model="editing.full_name" :class="inCls" class="mt-1" /></label>
            <label class="block text-slate-600">ID number<input v-model="editing.id_number" :class="inCls" class="mt-1" /></label>
            <label class="block text-slate-600">Contact<input v-model="editing.phone" :class="inCls" class="mt-1" /></label>
          </div>
          <template #footer>
            <button :class="BTN_OUTLINE" :disabled="savingEdit" @click="editing = null">Cancel</button>
            <button :class="BTN_PRIMARY" :disabled="savingEdit" @click="saveEdit">Save</button>
          </template>
        </UiModal>
      </template>
    </SupabaseGate>
  </div>
</template>
