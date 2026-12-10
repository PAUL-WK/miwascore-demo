<script setup>
// New loan for a farmer, secured on one or more of that farmer's parcels
import { ref, computed, watch, onMounted } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import UiModal from '@/components/ui/UiModal.vue'
import UiStatusPill from '@/components/ui/UiStatusPill.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { registerService } from '@/services/registerService.js'
import { CONFIDENCE_TONE, STAGE_TONE } from '@/utils/satelliteIndices.js'

const props = defineProps({ farmerId: { type: String, default: '' } })
const emit = defineEmits(['close', 'created'])

const farmers = ref([]), parcels = ref([]), chosen = ref([]), err = ref(''), saving = ref(false), loadingParcels = ref(false)
const find = ref('')
const today = new Date().toISOString().slice(0, 10)
const form = ref({ farmer_id: props.farmerId, amount_kes: '', purpose: '', applied_on: today, due_date: '', notes: '', status: 'SUBMITTED' })

onMounted(async () => {
  try { farmers.value = await registerService.farmers() } catch (e) { err.value = e.message }
})
const farmer = computed(() => farmers.value.find(f => f.id === form.value.farmer_id) || null)
const farmerList = computed(() => {
  const q = find.value.trim().toLowerCase()
  return farmers.value.filter(f => !q || [f.full_name, f.farmer_no, f.id_number, f.phone].join(' ').toLowerCase().includes(q)).slice(0, 200)
})
watch(farmer, async f => {
  chosen.value = []; parcels.value = []
  if (!f) return
  loadingParcels.value = true
  try {
    parcels.value = await registerService.parcelsOf(f.plot_nos)
    if (parcels.value.length === 1) chosen.value = [parcels.value[0].plot_no]
  } catch (e) { err.value = e.message }
  finally { loadingParcels.value = false }
})
const area = computed(() => parcels.value.filter(p => chosen.value.includes(p.plot_no)).reduce((a, p) => a + Number(p.area_ha || 0), 0))

async function save() {
  err.value = ''
  const f = form.value
  if (!f.farmer_id) return (err.value = 'Choose the farmer.')
  if (!(Number(f.amount_kes) > 0)) return (err.value = 'Enter the amount.')
  if (!chosen.value.length) return (err.value = 'Choose at least one parcel the loan is for.')
  if (f.due_date && f.due_date < f.applied_on) return (err.value = 'The due date is before the application date.')
  saving.value = true
  try {
    const loan = await registerService.createLoan({
      farmer_id: f.farmer_id, amount_kes: Number(f.amount_kes), purpose: f.purpose.trim() || null,
      applied_on: f.applied_on, due_date: f.due_date || null, notes: f.notes.trim() || null, status: f.status,
    }, chosen.value)
    emit('created', loan)
  } catch (e) { err.value = `Saving failed: ${e.message}` }
  finally { saving.value = false }
}
const inCls = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600'
</script>

<template>
  <UiModal title="New loan" width="max-w-3xl" @close="emit('close')">
    <div class="space-y-4 text-sm">
      <div v-if="!farmerId" class="grid gap-3 sm:grid-cols-2">
        <label class="block text-slate-600">Find farmer
          <input v-model="find" :class="inCls" class="mt-1" placeholder="Name, FRM number, ID number or phone" />
        </label>
        <label class="block text-slate-600">Farmer
          <select v-model="form.farmer_id" :class="inCls" class="mt-1">
            <option value="">Choose…</option>
            <option v-for="f in farmerList" :key="f.id" :value="f.id">{{ f.full_name }} · {{ f.farmer_no }}{{ f.id_number ? ` · ID ${f.id_number}` : '' }} ({{ f.parcel_count }} parcels)</option>
          </select>
        </label>
      </div>
      <p v-else-if="farmer" class="rounded-md bg-slate-50 px-3 py-2 text-slate-700">{{ farmer.full_name }} · {{ farmer.farmer_no }}<template v-if="farmer.id_number"> · ID {{ farmer.id_number }}</template></p>

      <div class="grid gap-3 sm:grid-cols-3">
        <label class="block text-slate-600">Amount (KES)
          <input v-model="form.amount_kes" type="number" min="1" step="100" :class="inCls" class="mt-1" />
        </label>
        <label class="block text-slate-600">Applied on
          <input v-model="form.applied_on" type="date" :class="inCls" class="mt-1" />
        </label>
        <label class="block text-slate-600">Due date
          <input v-model="form.due_date" type="date" :class="inCls" class="mt-1" />
        </label>
        <label class="block text-slate-600 sm:col-span-2">Purpose
          <input v-model="form.purpose" :class="inCls" class="mt-1" placeholder="e.g. fertiliser, weeding, ratoon management" />
        </label>
        <label class="block text-slate-600">Save as
          <select v-model="form.status" :class="inCls" class="mt-1">
            <option value="SUBMITTED">Submitted</option><option value="DRAFT">Draft</option>
          </select>
        </label>
      </div>

      <div v-if="farmer">
        <p class="mb-1.5 text-slate-600">Parcels the loan is for <span v-if="chosen.length" class="text-slate-500">({{ chosen.length }} chosen, {{ area.toFixed(2) }} ha)</span></p>
        <p v-if="loadingParcels" class="text-slate-500">Loading parcels…</p>
        <p v-else-if="!parcels.length" class="rounded-md bg-amber-50 px-3 py-2 text-amber-800">This farmer has no parcels. Attach a parcel first (import farmers with a PlotNo).</p>
        <div v-else class="max-h-64 overflow-auto rounded-md border border-slate-200">
          <table class="w-full text-sm">
            <thead class="sticky top-0 bg-slate-100 text-xs uppercase text-slate-700">
              <tr><th class="w-10 px-3 py-2" /><th class="px-3 py-2 text-left">PlotNo</th><th class="px-3 py-2 text-left">Layer</th><th class="px-3 py-2 text-right">Area (ha)</th><th class="px-3 py-2 text-left">Stage</th><th class="px-3 py-2 text-left">Cane confidence</th></tr>
            </thead>
            <tbody>
              <tr v-for="p in parcels" :key="p.plot_no" class="border-t border-slate-100">
                <td class="px-3 py-1.5"><input v-model="chosen" type="checkbox" :value="p.plot_no" /></td>
                <td class="px-3 py-1.5 font-mono">{{ p.plot_no }}</td>
                <td class="px-3 py-1.5">{{ p.layer_name }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ Number(p.area_ha).toFixed(2) }}</td>
                <td class="px-3 py-1.5"><UiStatusPill v-if="p.stage" :tone="STAGE_TONE[p.stage]" :label="p.stage" /><span v-else class="text-slate-400">No run yet</span></td>
                <td class="px-3 py-1.5"><UiStatusPill v-if="p.cane_confidence" :tone="CONFIDENCE_TONE[p.cane_confidence]" :label="p.cane_confidence" /><span v-else class="text-slate-400">—</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <label class="block text-slate-600">Notes
        <textarea v-model="form.notes" rows="2" :class="inCls" class="mt-1" />
      </label>
      <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-red-700">{{ err }}</p>
    </div>
    <template #footer>
      <button :class="BTN_OUTLINE" :disabled="saving" @click="emit('close')">Cancel</button>
      <button :class="BTN_PRIMARY" :disabled="saving" @click="save"><Loader2 v-if="saving" class="h-4 w-4 animate-spin" />Save loan</button>
    </template>
  </UiModal>
</template>
