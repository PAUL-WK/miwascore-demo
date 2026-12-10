<script setup>
// One loan: details and status, the farmer, and the parcels it is secured on with their satellite results
import { ref, computed, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ArrowLeft, User, LineChart, Trash2 } from 'lucide-vue-next'
import UiPageHeader from '@/components/ui/UiPageHeader.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import UiReadField from '@/components/ui/UiReadField.vue'
import UiDataTable from '@/components/ui/UiDataTable.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import UiRowOptions from '@/components/ui/UiRowOptions.vue'
import UiModal from '@/components/ui/UiModal.vue'
import SupabaseGate from '@/components/satellite/SupabaseGate.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { registerService, LOAN_NEXT } from '@/services/registerService.js'
import { CONFIDENCE_TONE, STAGE_TONE, DATE_CHECK_TONE } from '@/utils/satelliteIndices.js'
import { kes, fmtDate, fmtDateTime } from '@/utils/format.js'

const props = defineProps({ loanId: { type: String, required: true } })
const router = useRouter()
const route = useRoute()

const tab = ref(route.query.tab === 'parcels' ? 'parcels' : 'details')
const loan = ref(null), parcels = ref([]), err = ref(''), loading = ref(true)
const moving = ref(null), saving = ref(false)

async function load() {
  loading.value = true; err.value = ''
  try {
    loan.value = await registerService.loan(props.loanId)
    parcels.value = await registerService.parcelsOf(loan.value.plot_nos)
  } catch (e) { err.value = e.message }
  finally { loading.value = false }
}
watch(() => props.loanId, load)
watch(tab, t => router.replace({ query: t === 'details' ? {} : { tab: t } }))

const tabs = computed(() => [{ label: 'Details', value: 'details' }, { label: 'Parcels', value: 'parcels', count: parcels.value.length }])
const next = computed(() => LOAN_NEXT[loan.value?.status] || [])
const ACTION = { SUBMITTED: 'Submit', UNDER_REVIEW: 'Start review', APPROVED: 'Approve', REJECTED: 'Reject', DISBURSED: 'Disburse', REPAID: 'Mark repaid', DEFAULTED: 'Mark defaulted', CLOSED: 'Close' }
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const label = s => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase())
// What the satellite says about the parcels the loan is secured on
const check = computed(() => {
  const ps = parcels.value
  return {
    noRun: ps.filter(p => !p.stage).length,
    notCane: ps.filter(p => p.stage === 'not cane-like' || p.cane_confidence === 'low').length,
    mismatch: ps.filter(p => p.date_check === 'mismatch').length,
  }
})

const columns = [
  { key: 'plot_no', label: 'PlotNo', sortable: true },
  { key: 'field_code', label: 'Field ID', sortable: true },
  { key: 'layer_name', label: 'Layer', sortable: true },
  { key: 'area_ha', label: 'Area (ha)', sortable: true, align: 'right', sortValue: r => Number(r.area_ha) },
  { key: 'cycle_now', label: 'Cycle now', sortable: true },
  { key: 'stage', label: 'Stage', sortable: true },
  { key: 'expected_harvest_typical', label: 'Expected harvest', sortable: true },
  { key: 'date_check', label: 'Date check', sortable: true },
  { key: 'cane_confidence', label: 'Cane confidence', sortable: true },
  { key: 'options', label: 'Options', align: 'right' },
]
const options = p => [
  { label: 'Satellite trend', icon: LineChart, hidden: !p.status_run_id,
    onClick: () => router.push({ path: `/satellite-run-${p.status_run_id}`, query: { field: p.gid, tab: 'trend' } }) },
]

function startMove(status) {
  moving.value = { status, disbursed_on: new Date().toISOString().slice(0, 10), due_date: loan.value.due_date || '', notes: loan.value.notes || '' }
}
async function saveMove() {
  const m = moving.value
  const extra = { notes: m.notes.trim() || null }
  if (m.status === 'DISBURSED') {
    if (!m.disbursed_on) return (err.value = 'Enter the disbursement date.')
    Object.assign(extra, { disbursed_on: m.disbursed_on, due_date: m.due_date || null })
  }
  saving.value = true
  try { await registerService.setLoanStatus(props.loanId, m.status, extra); moving.value = null; await load() }
  catch (e) { err.value = e.message }
  finally { saving.value = false }
}
async function remove() {
  if (!confirm(`Delete draft loan ${loan.value.loan_no}?`)) return
  try { await registerService.deleteLoan(props.loanId); router.push('/register-loans') } catch (e) { err.value = e.message }
}
const inCls = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600'
</script>

<template>
  <div class="space-y-4">
    <SupabaseGate @ready="load">
      <template #default>
        <UiPageHeader>
          <template #title>
            <button class="mr-2 inline-flex align-middle text-slate-500 hover:text-brand-700" title="Back to loans" @click="router.push('/register-loans')"><ArrowLeft class="h-5 w-5" /></button>
            Loan {{ loan?.loan_no ?? '…' }}
          </template>
          <template #subtitle><template v-if="loan">{{ loan.farmer_name }} · {{ kes(loan.amount_kes) }} · {{ plural(loan.plot_nos.length, 'parcel') }}, {{ Number(loan.area_ha).toFixed(2) }} ha</template></template>
          <template v-if="loan">
            <UiStatusPill :status="loan.status" />
            <button :class="BTN_OUTLINE" @click="router.push(`/register-farmer-${loan.farmer_id}`)"><User class="h-4 w-4" /> Farmer</button>
            <button v-if="loan.status === 'DRAFT'" :class="BTN_OUTLINE" @click="remove"><Trash2 class="h-4 w-4" /> Delete</button>
            <button v-for="s in next" :key="s" :class="s === 'REJECTED' || s === 'DEFAULTED' ? BTN_OUTLINE : BTN_PRIMARY" @click="startMove(s)">{{ ACTION[s] }}</button>
          </template>
        </UiPageHeader>
        <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>

        <div v-if="loan" class="rounded-lg border border-slate-200 bg-white">
          <div class="px-4 pt-2"><UiTabs v-model="tab" :tabs="tabs" /></div>

          <div v-if="tab === 'details'" class="space-y-5 p-4">
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <UiReadField label="Loan No" :value="loan.loan_no" />
              <UiReadField label="Status" :value="label(loan.status)" />
              <UiReadField label="Amount" :value="kes(loan.amount_kes)" />
              <UiReadField label="Purpose" :value="loan.purpose" />
              <UiReadField label="Applied on" :value="fmtDate(loan.applied_on)" />
              <UiReadField label="Disbursed on" :value="loan.disbursed_on ? fmtDate(loan.disbursed_on) : null" />
              <UiReadField label="Due date" :value="loan.due_date ? fmtDate(loan.due_date) : null" />
              <UiReadField label="Last updated" :value="fmtDateTime(loan.updated_at)" />
            </div>
            <div>
              <h3 class="mb-3 text-[15px] font-medium text-brand-700">Farmer</h3>
              <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <UiReadField label="Name" :value="loan.farmer_name" />
                <UiReadField label="Farmer No" :value="loan.farmer_no" />
                <UiReadField label="ID number" :value="loan.farmer_id_number" />
                <UiReadField label="Contact" :value="loan.farmer_phone" />
              </div>
            </div>
            <div>
              <h3 class="mb-3 text-[15px] font-medium text-brand-700">Parcels on satellite</h3>
              <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <UiReadField label="Parcels" :value="`${parcels.length} (${loan.plot_nos.join(', ')})`" />
                <UiReadField label="Without a satellite run" :value="check.noRun" />
                <UiReadField label="Not cane-like or low confidence" :value="check.notCane" />
                <UiReadField label="Recorded date doesn't match" :value="check.mismatch" />
              </div>
            </div>
            <UiReadField label="Notes" :value="loan.notes" />
          </div>

          <div v-else class="p-4">
            <UiDataTable :columns="columns" :rows="parcels" row-key="plot_no" :loading="loading" :default-sort="{ key: 'plot_no', dir: 'asc' }" empty-text="No parcels on this loan.">
              <template #cell-plot_no="{ row }"><span class="whitespace-nowrap font-mono text-xs font-medium text-slate-900">{{ row.plot_no }}</span></template>
              <template #cell-field_code="{ row }">{{ row.field_code || '—' }}</template>
              <template #cell-layer_name="{ row }"><span class="whitespace-nowrap">{{ row.layer_name }}</span></template>
              <template #cell-area_ha="{ row }"><span class="tabular-nums">{{ Number(row.area_ha).toFixed(2) }}</span></template>
              <template #cell-cycle_now="{ row }"><span class="whitespace-nowrap">{{ row.cycle_now || '—' }}</span></template>
              <template #cell-stage="{ row }"><UiStatusPill v-if="row.stage" :tone="STAGE_TONE[row.stage]" :label="row.stage" /><span v-else class="text-slate-400">No run yet</span></template>
              <template #cell-expected_harvest_typical="{ row }"><span class="whitespace-nowrap tabular-nums">{{ row.expected_harvest_typical ? fmtDate(row.expected_harvest_typical) : '—' }}</span></template>
              <template #cell-date_check="{ row }"><UiStatusPill v-if="row.date_check" :tone="DATE_CHECK_TONE[row.date_check]" :label="row.date_check" /><span v-else class="text-slate-400">—</span></template>
              <template #cell-cane_confidence="{ row }"><UiStatusPill v-if="row.cane_confidence" :tone="CONFIDENCE_TONE[row.cane_confidence]" :label="row.cane_confidence" /><span v-else class="text-slate-400">—</span></template>
              <template #cell-options="{ row }"><UiRowOptions labelled :items="options(row)" /></template>
            </UiDataTable>
          </div>
        </div>

        <UiModal v-if="moving" :title="`${ACTION[moving.status]}: ${loan.loan_no}`" @close="moving = null">
          <div class="space-y-3 text-sm">
            <p class="text-slate-700">Change the status from {{ label(loan.status) }} to {{ label(moving.status) }}.</p>
            <template v-if="moving.status === 'DISBURSED'">
              <label class="block text-slate-600">Disbursed on<input v-model="moving.disbursed_on" type="date" :class="inCls" class="mt-1" /></label>
              <label class="block text-slate-600">Due date<input v-model="moving.due_date" type="date" :class="inCls" class="mt-1" /></label>
            </template>
            <label class="block text-slate-600">Notes<textarea v-model="moving.notes" rows="3" :class="inCls" class="mt-1" /></label>
          </div>
          <template #footer>
            <button :class="BTN_OUTLINE" :disabled="saving" @click="moving = null">Cancel</button>
            <button :class="BTN_PRIMARY" :disabled="saving" @click="saveMove">Save</button>
          </template>
        </UiModal>
      </template>
    </SupabaseGate>
  </div>
</template>
