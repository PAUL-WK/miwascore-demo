<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  MapPin, Search, RefreshCw, UploadCloud, ChevronLeft, ChevronRight,
  RotateCcw, Filter, X, Settings, SlidersHorizontal, MoreVertical, Eye, Pencil,
} from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'
import UploadParcelsModal from '@/components/parcels/UploadParcelsModal.vue'

const router = useRouter()
const route  = useRoute()
const store  = useFarmerStore()

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100]
const page      = ref(0)
const size      = ref(10)
const cqlFilter = ref('')
const cqlDraft  = ref('')
const showUpload        = ref(false)
const syncing           = ref(false)
const syncMsg           = ref('')
const showColumnPicker  = ref(false)
const activeMenuId      = ref(null)   // feature.id whose row-menu is open

// ── Column management ─────────────────────────────────────────────────────────

// Patterns for columns that come from backend stamping or PostGIS internals.
// Hidden by default so the finance table shows only the shapefile attributes.
const INTERNAL_PATTERNS = [
  /^(fid|ogc_fid|gid|objectid)$/i,
  /^layer_id$/i,
  /^feature_code$/i,
  /^(geom|geometry|the_geom|wkb_geometry|shape)$/i,
  /^(date_deleted|date_modified|updated_at|modified_at)$/i,
  /^(created_by|updated_by|modified_by)$/i,
]

function isInternal(col) {
  return INTERNAL_PATTERNS.some(p => p.test(col))
}

// Per-layer column preference stored in localStorage
const storedHidden = ref(null)   // null = use defaults; Set = explicit user choice

function hiddenKey() {
  const id = getLayerId()
  return id ? `financePortal_hiddenCols_${id}` : null
}

function loadColumnPrefs() {
  const key = hiddenKey()
  if (!key) { storedHidden.value = null; return }
  const raw = localStorage.getItem(key)
  if (raw) {
    try { storedHidden.value = new Set(JSON.parse(raw)) } catch { storedHidden.value = null }
  } else {
    storedHidden.value = null
  }
}

function saveColumnPrefs(set) {
  const key = hiddenKey()
  if (key) localStorage.setItem(key, JSON.stringify([...set]))
}

// All columns from the first feature's properties
const allColumns = computed(() => {
  const props = gisFeatures.value[0]?.properties
  return props ? Object.keys(props) : []
})

// Default hidden = all internal-pattern columns found in the data
const defaultHidden = computed(() => new Set(allColumns.value.filter(isInternal)))

const hiddenCols = computed(() => storedHidden.value ?? defaultHidden.value)

const visibleColumns = computed(() => allColumns.value.filter(c => !hiddenCols.value.has(c)))

const hiddenCount = computed(() => allColumns.value.length - visibleColumns.value.length)

function toggleColumn(col) {
  const next = new Set(hiddenCols.value)
  next.has(col) ? next.delete(col) : next.add(col)
  storedHidden.value = next
  saveColumnPrefs(next)
}

function resetColumns() {
  storedHidden.value = null
  const key = hiddenKey()
  if (key) localStorage.removeItem(key)
}

function showAllColumns() {
  storedHidden.value = new Set()
  saveColumnPrefs(new Set())
}

// ── Row selection ─────────────────────────────────────────────────────────────

const selected = ref(new Set())

const allPageSelected = computed(() =>
  gisFeatures.value.length > 0 && gisFeatures.value.every(f => selected.value.has(f.id))
)

const someSelected = computed(() =>
  gisFeatures.value.some(f => selected.value.has(f.id)) && !allPageSelected.value
)

function toggleSelectAll() {
  const next = new Set(selected.value)
  allPageSelected.value
    ? gisFeatures.value.forEach(f => next.delete(f.id))
    : gisFeatures.value.forEach(f => next.add(f.id))
  selected.value = next
}

function toggleRow(featureId) {
  const next = new Set(selected.value)
  next.has(featureId) ? next.delete(featureId) : next.add(featureId)
  selected.value = next
}

function clearSelection() {
  selected.value = new Set()
}

// ── Data ──────────────────────────────────────────────────────────────────────

const gisFeatures = computed(() => store.layerData.features || [])
const totalPages  = computed(() => Math.max(1, Math.ceil(store.layerDataCount / size.value)))

function formatCell(val) {
  if (val == null) return '—'
  if (typeof val === 'number') return Number.isInteger(val) ? val : val.toFixed(2)
  return String(val)
}

function getLayerId() {
  return route.query.layer || store.parcelsLayerId
}

async function load() {
  const layerId = getLayerId()
  if (!layerId) return
  await store.fetchLayerData(layerId, {
    page: page.value,
    size: size.value,
    cqlFilter: cqlFilter.value || null,
  })
}

function applyFilter() {
  cqlFilter.value = cqlDraft.value.trim()
  page.value = 0
}

function clearFilter() {
  cqlDraft.value = ''
  cqlFilter.value = ''
  page.value = 0
}

function onSizeChange() {
  page.value = 0
  load()
}

function prev() { if (page.value > 0) { page.value-- } }
function next() { if (page.value < totalPages.value - 1) { page.value++ } }

async function sync() {
  syncing.value = true
  syncMsg.value = ''
  try {
    const result = await store.syncFeatures(getLayerId())
    const n = result?.synced ?? 0
    syncMsg.value = `Synced ${n} feature${n !== 1 ? 's' : ''} from GIS.`
    await load()
  } catch {
    syncMsg.value = 'Sync failed. Check GIS service.'
  } finally {
    syncing.value = false
    setTimeout(() => { syncMsg.value = '' }, 4000)
  }
}

function viewParcel(feature) {
  router.push(`/parcel-${encodeURIComponent(feature.id)}`)
}

function editParcel(feature) {
  router.push({ path: `/parcel-${encodeURIComponent(feature.id)}`, query: { edit: 'true' } })
}

function onUploaded() {
  showUpload.value = false
  load()
}

function toggleMenu(featureId) {
  activeMenuId.value = activeMenuId.value === featureId ? null : featureId
}

function closeMenu() {
  activeMenuId.value = null
}

// Reset selection + reload prefs when the active layer changes
watch([() => route.query.layer, () => store.parcelsLayerId], () => {
  selected.value = new Set()
  loadColumnPrefs()
})

watch([cqlFilter, page], load)


onMounted(async () => {
  const queryLayer = route.query.layer
  if (queryLayer) {
    store.setParcelsLayerId(queryLayer)
  } else {
    store.initParcelsLayerFromStorage()
  }
  loadColumnPrefs()
  await load()
})
</script>

<template>
  <div class="p-6 space-y-4" @click="closeMenu">

    <!-- Header -->
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-xl font-bold text-gray-800">Parcels</h1>
        <p class="text-sm text-gray-500 mt-0.5">
          GIS plot boundaries and attributes
          <span v-if="store.layerDataCount" class="ml-1 font-semibold text-gray-700">
            · {{ store.layerDataCount.toLocaleString() }} total
          </span>
        </p>
      </div>
      <div class="flex items-center gap-2">
        <button
          @click.stop="sync"
          :disabled="syncing || store.layerDataLoading"
          class="flex items-center gap-1.5 text-sm font-medium text-gray-600 border border-gray-200 px-3 py-2 rounded-lg hover:bg-gray-50 disabled:opacity-40"
        >
          <RotateCcw class="w-4 h-4" :class="{ 'animate-spin': syncing }" />
          Sync
        </button>
        <button
          @click.stop="showColumnPicker = true"
          :disabled="!allColumns.length"
          class="relative flex items-center gap-1.5 text-sm font-medium text-gray-600 border border-gray-200 px-3 py-2 rounded-lg hover:bg-gray-50 disabled:opacity-40"
        >
          <SlidersHorizontal class="w-4 h-4" />
          Columns
          <span
            v-if="hiddenCount > 0"
            class="ml-0.5 text-xs bg-primary-100 text-primary-700 rounded-full px-1.5 py-px font-semibold"
          >
            {{ hiddenCount }} hidden
          </span>
        </button>
        <button
          @click.stop="showUpload = true"
          class="flex items-center gap-2 bg-primary-500 text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-primary-600"
        >
          <UploadCloud class="w-4 h-4" />
          Upload
        </button>
      </div>
    </div>

    <!-- Not configured warning -->
    <div
      v-if="!getLayerId()"
      class="flex items-center gap-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-4 py-3 text-sm"
    >
      <Settings class="w-4 h-4 flex-shrink-0 text-amber-600" />
      <span>
        No finance layer configured.
        <router-link to="/layers" class="font-semibold underline hover:text-amber-900">Go to Data Layers → Configure</router-link>
        to select a parcel layer.
      </span>
    </div>

    <!-- Sync feedback -->
    <div v-if="syncMsg" class="text-sm bg-green-50 text-green-700 border border-green-200 rounded-lg px-4 py-2">
      {{ syncMsg }}
    </div>

    <!-- CQL Filter bar -->
    <div class="flex gap-2">
      <div class="relative flex-1">
        <Filter class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          v-model="cqlDraft"
          @keydown.enter="applyFilter"
          type="text"
          placeholder='CQL filter — e.g. "Area (ha)" > 5'
          class="w-full pl-9 pr-4 py-2.5 text-sm font-mono border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400"
        />
      </div>
      <button
        @click="applyFilter"
        :disabled="store.layerDataLoading"
        class="flex items-center gap-1.5 text-sm font-semibold bg-primary-500 text-white px-4 py-2 rounded-lg hover:bg-primary-600 disabled:opacity-40"
      >
        <Search class="w-4 h-4" />
        Apply
      </button>
      <button
        v-if="cqlFilter"
        @click="clearFilter"
        class="flex items-center gap-1.5 text-sm text-gray-600 border border-gray-200 px-3 py-2 rounded-lg hover:bg-gray-50"
      >
        <X class="w-4 h-4" />
        Clear
      </button>
      <button @click="load" class="px-2 text-primary-600 hover:text-primary-700">
        <RefreshCw class="w-4 h-4" :class="{ 'animate-spin': store.layerDataLoading }" />
      </button>
    </div>

    <!-- Active filter chip -->
    <div v-if="cqlFilter" class="flex items-center gap-2 text-xs text-primary-700 bg-primary-50 border border-primary-100 rounded-lg px-3 py-2">
      <Filter class="w-3.5 h-3.5 flex-shrink-0" />
      <span class="font-mono truncate">{{ cqlFilter }}</span>
      <button @click="clearFilter" class="ml-auto text-primary-400 hover:text-primary-600"><X class="w-3.5 h-3.5" /></button>
    </div>

    <!-- Selection bar -->
    <div
      v-if="selected.size > 0"
      class="flex items-center gap-3 bg-primary-50 border border-primary-200 rounded-lg px-4 py-2.5"
    >
      <span class="text-sm font-semibold text-primary-700">
        {{ selected.size }} parcel{{ selected.size !== 1 ? 's' : '' }} selected
      </span>
      <span class="text-xs text-primary-400">Use for bulk actions below</span>
      <div class="flex-1" />
      <button
        @click="clearSelection"
        class="text-xs text-gray-600 border border-gray-200 bg-white px-3 py-1.5 rounded-lg hover:bg-gray-50"
      >
        Clear
      </button>
    </div>

    <!-- Table -->
    <div class="bg-white rounded-lg shadow-sm border border-gray-100 overflow-hidden">

      <!-- Loading skeleton -->
      <div v-if="store.layerDataLoading" class="p-6 space-y-3">
        <div v-for="i in 8" :key="i" class="animate-pulse bg-gray-100 rounded h-10" />
      </div>

      <!-- Empty — no data -->
      <div v-else-if="!gisFeatures.length && !cqlFilter" class="p-12 text-center">
        <MapPin class="w-10 h-10 text-gray-300 mx-auto mb-3" />
        <p class="text-gray-500 font-medium mb-1">No features in this layer yet.</p>
        <p class="text-gray-400 text-sm mb-4">Upload a shapefile or GeoJSON, or sync from the GIS service.</p>
        <div class="flex gap-2 justify-center">
          <button @click="sync" class="text-sm text-gray-600 border border-gray-200 px-3 py-1.5 rounded-lg hover:bg-gray-50">Sync from GIS</button>
          <button @click="showUpload = true" class="text-sm bg-primary-500 text-white px-3 py-1.5 rounded-lg hover:bg-primary-600">Upload Parcels</button>
        </div>
      </div>

      <!-- Empty — no filter results -->
      <div v-else-if="!gisFeatures.length && cqlFilter" class="p-10 text-center">
        <Search class="w-8 h-8 text-gray-300 mx-auto mb-2" />
        <p class="text-sm text-gray-500">No features match the current filter.</p>
        <button @click="clearFilter" class="mt-2 text-xs text-primary-600 hover:underline">Clear filter</button>
      </div>

      <!-- Data table -->
      <div v-else class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="bg-gray-50 border-b border-gray-100 sticky top-0">
            <tr>
              <!-- Select-all -->
              <th class="px-4 py-3 w-10">
                <input
                  type="checkbox"
                  :checked="allPageSelected"
                  @change="toggleSelectAll"
                  class="rounded border-gray-300 text-primary-500 focus:ring-primary-400 cursor-pointer"
                />
              </th>
              <th
                v-for="col in visibleColumns"
                :key="col"
                class="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase whitespace-nowrap"
              >
                {{ col }}
              </th>
              <th class="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase w-16"></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-50">
            <tr
              v-for="feature in gisFeatures"
              :key="feature.id"
              class="hover:bg-gray-50 transition-colors"
              :class="{ 'bg-primary-50/50': selected.has(feature.id) }"
            >
              <!-- Row checkbox -->
              <td class="px-4 py-3 w-10" @click.stop>
                <input
                  type="checkbox"
                  :checked="selected.has(feature.id)"
                  @change="toggleRow(feature.id)"
                  class="rounded border-gray-300 text-primary-500 focus:ring-primary-400 cursor-pointer"
                />
              </td>

              <!-- Data cells — click row to view -->
              <td
                v-for="(col, idx) in visibleColumns"
                :key="col"
                class="px-4 py-3 text-gray-700 whitespace-nowrap max-w-[200px] truncate cursor-pointer"
                :title="String(feature.properties?.[col] ?? '')"
                @click="viewParcel(feature)"
              >
                <template v-if="idx === 0">
                  <div class="flex items-center gap-2">
                    <div class="w-7 h-7 rounded-md bg-green-100 flex items-center justify-center flex-shrink-0">
                      <MapPin class="w-3.5 h-3.5 text-green-600" />
                    </div>
                    <span class="font-semibold">{{ formatCell(feature.properties?.[col]) }}</span>
                  </div>
                </template>
                <template v-else>{{ formatCell(feature.properties?.[col]) }}</template>
              </td>

              <!-- Row actions menu -->
              <td class="px-3 py-3 text-right relative" @click.stop>
                <button
                  @click.stop="toggleMenu(feature.id)"
                  class="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
                  title="Actions"
                >
                  <MoreVertical class="w-4 h-4" />
                </button>

                <div
                  v-if="activeMenuId === feature.id"
                  class="absolute right-3 top-10 z-20 bg-white rounded-lg shadow-lg border border-gray-100 py-1 min-w-[130px]"
                >
                  <button
                    @click.stop="viewParcel(feature); closeMenu()"
                    class="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    <Eye class="w-3.5 h-3.5 text-gray-400" />
                    View details
                  </button>
                  <button
                    @click.stop="editParcel(feature); closeMenu()"
                    class="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    <Pencil class="w-3.5 h-3.5 text-gray-400" />
                    Edit attributes
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Pagination -->
    <div v-if="store.layerDataCount > 0" class="flex items-center justify-between text-sm text-gray-500">
      <div class="flex items-center gap-3">
        <span>
          Page {{ page + 1 }} of {{ totalPages }}
          <span v-if="store.layerDataCount"> · {{ store.layerDataCount.toLocaleString() }} total</span>
        </span>
      </div>
      <div class="flex items-center gap-3">
        <div class="flex items-center gap-1.5">
          <span class="text-xs text-gray-400">Rows per page</span>
          <select
            v-model="size"
            @change="onSizeChange"
            class="text-xs border border-gray-200 rounded-lg px-2 py-1.5 text-gray-700 focus:outline-none focus:ring-2 focus:ring-primary-400 bg-white"
          >
            <option v-for="opt in PAGE_SIZE_OPTIONS" :key="opt" :value="opt">{{ opt }}</option>
          </select>
        </div>
        <div class="flex gap-1">
          <button @click="prev" :disabled="page === 0 || store.layerDataLoading" class="p-1.5 rounded hover:bg-gray-100 disabled:opacity-40">
            <ChevronLeft class="w-4 h-4" />
          </button>
          <button @click="next" :disabled="page >= totalPages - 1 || store.layerDataLoading" class="p-1.5 rounded hover:bg-gray-100 disabled:opacity-40">
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>

    <UploadParcelsModal v-if="showUpload" @close="showUpload = false" @uploaded="onUploaded" />
  </div>

  <!-- Column picker modal -->
  <teleport v-if="showColumnPicker" to="body">
    <div
      class="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4"
      @click.self="showColumnPicker = false"
    >
      <div class="bg-white rounded-xl shadow-xl w-full max-w-sm p-5 space-y-4">

        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="font-bold text-gray-800">Visible Columns</h3>
            <p class="text-xs text-gray-400 mt-0.5">
              {{ visibleColumns.length }} of {{ allColumns.length }} shown ·
              <button @click="resetColumns" class="text-primary-500 hover:underline">Reset defaults</button>
              ·
              <button @click="showAllColumns" class="text-primary-500 hover:underline">Show all</button>
            </p>
          </div>
          <button @click="showColumnPicker = false" class="text-gray-400 hover:text-gray-600">
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="max-h-80 overflow-y-auto space-y-0.5">
          <label
            v-for="col in allColumns"
            :key="col"
            class="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-gray-50 cursor-pointer"
          >
            <input
              type="checkbox"
              :checked="!hiddenCols.has(col)"
              @change="toggleColumn(col)"
              class="rounded border-gray-300 text-primary-500 focus:ring-primary-400 flex-shrink-0"
            />
            <span class="text-sm text-gray-700 flex-1 min-w-0 truncate" :title="col">{{ col }}</span>
            <span
              v-if="isInternal(col)"
              class="text-xs text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded flex-shrink-0"
            >
              internal
            </span>
          </label>
        </div>

        <button
          @click="showColumnPicker = false"
          class="w-full bg-primary-500 text-white text-sm font-semibold py-2.5 rounded-lg hover:bg-primary-600"
        >
          Done
        </button>
      </div>
    </div>
  </teleport>
</template>
