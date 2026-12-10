<script setup>
// Queue a satellite index run: layer, indices, period and how to harmonise the values.
import { ref, computed, onMounted } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import UiModal from '@/components/ui/UiModal.vue'
import { BTN_PRIMARY, BTN_OUTLINE } from '@/components/ui/styles.js'
import { SAT_INDICES, PERIODS, STATS } from '@/utils/satelliteIndices.js'
import { satelliteService } from '@/services/satelliteService.js'

const props = defineProps({
  layerId: { type: String, default: '' },
  featureGids: { type: Array, default: null },   // only these rows, e.g. features just added
})
const emit = defineEmits(['close', 'created'])

const today = new Date()
const iso = d => d.toISOString().slice(0, 10)
const threeYearsAgo = new Date(Date.UTC(today.getUTCFullYear() - 3, today.getUTCMonth(), 1))

const layers = ref([]), loadingLayers = ref(true)
const form = ref({
  layer_id: props.layerId,
  feature_gids: props.featureGids?.length ? [...props.featureGids] : null,
  name: props.featureGids?.length ? `New features (${props.featureGids.length})` : '',
  indices: ['ndre', 'cire'],
  start_date: iso(threeYearsAgo),
  end_date: iso(today),
  period: 'month',
  stat: 'mean',
  cloud_threshold: 0.6,
  min_clear_fraction: 0.7,
  detect_seasons: true,
})
const saving = ref(false), err = ref('')

onMounted(async () => {
  try {
    layers.value = await satelliteService.listLayers()
    if (!form.value.layer_id && layers.value.length) form.value.layer_id = layers.value[0].id
  } catch (e) { err.value = e.message }
  finally { loadingLayers.value = false }
})

const months = computed(() => {
  const s = new Date(form.value.start_date), e = new Date(form.value.end_date)
  return isNaN(s) || isNaN(e) ? 0 : Math.max(0, (e.getFullYear() - s.getFullYear()) * 12 + e.getMonth() - s.getMonth())
})
const ndreAdded = computed(() => form.value.detect_seasons && !form.value.indices.includes('ndre'))
const selected = computed(() => layers.value.find(l => l.id === form.value.layer_id))

function toggle(k) {
  const i = form.value.indices.indexOf(k)
  i >= 0 ? form.value.indices.splice(i, 1) : form.value.indices.push(k)
}

async function submit() {
  err.value = ''
  const f = form.value
  if (!f.layer_id) return (err.value = 'Choose a layer.')
  if (!f.indices.length) return (err.value = 'Choose at least one index.')
  if (!(f.end_date > f.start_date)) return (err.value = 'The end date must be after the start date.')
  if (f.start_date < '2017-04-01') return (err.value = 'Sentinel-2 surface reflectance with cloud scores starts in 2017. Choose a later start date.')
  saving.value = true
  try {
    const run = await satelliteService.createRun({ ...f, name: f.name.trim() || null, indices: [...f.indices],
      stat: f.period === 'scene' ? 'mean' : f.stat })
    emit('created', run)
  } catch (e) { err.value = e.message }
  finally { saving.value = false }
}
const inCls = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600'
</script>

<template>
  <UiModal title="New run" width="max-w-2xl" @close="emit('close')">
    <form class="space-y-4 text-sm" @submit.prevent="submit">
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="block text-slate-600">Layer
          <select v-model="form.layer_id" :class="inCls" :disabled="loadingLayers || !!form.feature_gids">
            <option v-if="!layers.length" value="">{{ loadingLayers ? 'Loading…' : 'No layers yet' }}</option>
            <option v-for="l in layers" :key="l.id" :value="l.id">{{ l.name }} ({{ l.feature_count }} fields)</option>
          </select>
        </label>
        <label class="block text-slate-600">Run name (optional)
          <input v-model="form.name" :class="inCls" maxlength="120" placeholder="e.g. Pilot 2023-2026" />
        </label>
      </div>

      <fieldset>
        <legend class="mb-1.5 text-slate-600">Indices</legend>
        <div class="grid gap-2 sm:grid-cols-2">
          <label v-for="ix in SAT_INDICES" :key="ix.key"
            class="flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2"
            :class="form.indices.includes(ix.key) ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'">
            <input type="checkbox" class="mt-0.5" :checked="form.indices.includes(ix.key)" @change="toggle(ix.key)" />
            <span><span class="font-medium text-slate-800">{{ ix.label }}</span> <span class="text-slate-600">{{ ix.name }}</span>
              <span class="block font-mono text-xs text-slate-500">{{ ix.formula }}</span></span>
          </label>
        </div>
      </fieldset>

      <div class="grid gap-3 sm:grid-cols-4">
        <label class="block text-slate-600">From
          <input v-model="form.start_date" type="date" :class="inCls" min="2017-04-01" />
        </label>
        <label class="block text-slate-600">To
          <input v-model="form.end_date" type="date" :class="inCls" />
        </label>
        <label class="block text-slate-600">Period
          <select v-model="form.period" :class="inCls">
            <option v-for="p in PERIODS" :key="p.value" :value="p.value">{{ p.label }}</option>
          </select>
        </label>
        <label class="block text-slate-600">Value per period
          <select v-model="form.stat" :class="inCls" :disabled="form.period === 'scene'">
            <option v-for="s in STATS" :key="s.value" :value="s.value">{{ s.label }}</option>
          </select>
        </label>
      </div>
      <p class="-mt-2 text-xs text-slate-500">Every clear scene is saved to the indices table. The period and value set how they are combined in indices_harmonized, which the graphs use.</p>

      <div class="grid gap-3 sm:grid-cols-2">
        <label class="block text-slate-600">Cloud screening
          <select v-model.number="form.cloud_threshold" :class="inCls">
            <option :value="0.5">Relaxed (more scenes, some haze)</option>
            <option :value="0.6">Standard</option>
            <option :value="0.7">Strict (fewer, cleaner scenes)</option>
          </select>
        </label>
        <label class="block text-slate-600">Use a scene when the field is at least
          <select v-model.number="form.min_clear_fraction" :class="inCls">
            <option :value="0.5">50% clear</option><option :value="0.7">70% clear</option><option :value="0.9">90% clear</option>
          </select>
        </label>
      </div>

      <label class="flex items-start gap-2 text-slate-700">
        <input v-model="form.detect_seasons" type="checkbox" class="mt-0.5" />
        <span>Find harvests and seasons, and check the recorded plant / ratoon dates
          <span class="block text-xs text-slate-500">Uses NDRE week by week.<template v-if="ndreAdded"> NDRE will be added to this run.</template></span></span>
      </label>

      <p class="rounded-md bg-slate-50 px-3 py-2 text-slate-600">
        <template v-if="form.feature_gids">Only the {{ form.feature_gids.length }} feature{{ form.feature_gids.length === 1 ? '' : 's' }} just added (gid {{ form.feature_gids.length > 8 ? `${form.feature_gids[0]} to ${form.feature_gids[form.feature_gids.length - 1]}` : form.feature_gids.join(', ') }})</template>
        <template v-else>{{ selected ? selected.feature_count : 0 }} fields</template> over about {{ months }} months.
        The run is queued and the worker picks it up within about 15 minutes.
      </p>
      <p v-if="err" class="rounded-md bg-red-50 px-3 py-2 text-red-700">{{ err }}</p>
    </form>

    <template #footer>
      <button :class="BTN_OUTLINE" :disabled="saving" @click="emit('close')">Cancel</button>
      <button :class="BTN_PRIMARY" :disabled="saving || !layers.length" @click="submit">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" /> Queue run
      </button>
    </template>
  </UiModal>
</template>
