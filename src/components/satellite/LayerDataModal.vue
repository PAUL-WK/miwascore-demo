<script setup>
// The rows of a layer table (without geometry), a page at a time
import { ref, computed, onMounted } from 'vue'
import UiModal from '@/components/ui/UiModal.vue'
import UiPaginator from '@/components/ui/UiPaginator.vue'
import { satelliteService } from '@/services/satelliteService.js'

const props = defineProps({ layer: { type: Object, required: true } })
defineEmits(['close'])

const rows = ref([]), page = ref(0), size = ref(20), loading = ref(false), err = ref('')
const cols = computed(() => ['gid', 'plot_no', ...(props.layer.columns || []).map(c => c.column), 'area_ha'])

async function load() {
  loading.value = true; err.value = ''
  try { rows.value = await satelliteService.layerRows(props.layer.id, size.value, page.value * size.value) }
  catch (e) { err.value = e.message }
  finally { loading.value = false }
}
function setPage(p) { page.value = p; load() }
function setSize(s) { size.value = s; page.value = 0; load() }
onMounted(load)
const show = v => (v === null || v === undefined || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v)
</script>

<template>
  <UiModal :title="`${layer.name} (${layer.table_name})`" width="max-w-5xl" @close="$emit('close')">
    <p v-if="err" class="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{{ err }}</p>
    <div class="overflow-hidden rounded-lg border border-slate-200">
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="bg-slate-100"><tr>
            <th v-for="c in cols" :key="c" class="whitespace-nowrap px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-700">{{ c }}</th>
          </tr></thead>
          <tbody>
            <tr v-if="loading"><td :colspan="cols.length" class="px-4 py-8 text-center text-slate-500">Loading…</td></tr>
            <tr v-for="r in rows" v-else :key="r.gid" class="border-t border-slate-100 text-slate-700">
              <td v-for="c in cols" :key="c" class="whitespace-nowrap px-4 py-2.5">{{ show(r[c]) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="border-t border-slate-200">
        <UiPaginator :total="layer.feature_count" :page="page" :size="size" @update:page="setPage" @update:size="setSize" />
      </div>
    </div>
  </UiModal>
</template>
