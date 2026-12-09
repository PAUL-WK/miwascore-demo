<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  Layers, Plus, UploadCloud, Eye, Trash2, RefreshCw,
  AlertTriangle, Loader, Settings, CheckCircle2, ChevronLeft, ChevronRight,
} from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'
import AddLayerModal      from '@/components/layers/AddLayerModal.vue'
import UploadParcelsModal from '@/components/parcels/UploadParcelsModal.vue'

const router = useRouter()
const store  = useFarmerStore()

const PAGE_SIZE_OPTIONS = [10, 20, 50]
const page   = ref(0)
const size   = ref(10)
const showAddLayer  = ref(false)
const uploadTarget  = ref(null)
const confirmDelete = ref(null)
const deleteError   = ref('')
const showConfig    = ref(false)
const configLayerId = ref('')

// Client-side pagination over store.layers
const totalPages  = computed(() => Math.max(1, Math.ceil(store.layers.length / size.value)))
const pagedLayers = computed(() => store.layers.slice(page.value * size.value, (page.value + 1) * size.value))

const GEOM_META = {
  Polygon:         { label: 'Polygon',        color: 'text-green-700 bg-green-50 border-green-200' },
  MultiPolygon:    { label: 'MultiPolygon',   color: 'text-green-700 bg-green-50 border-green-200' },
  Point:           { label: 'Point',          color: 'text-blue-700 bg-blue-50 border-blue-200' },
  MultiPoint:      { label: 'MultiPoint',     color: 'text-blue-700 bg-blue-50 border-blue-200' },
  LineString:      { label: 'LineString',     color: 'text-purple-700 bg-purple-50 border-purple-200' },
  MultiLineString: { label: 'MultiLineString',color: 'text-purple-700 bg-purple-50 border-purple-200' },
}

function geomMeta(type) {
  return GEOM_META[type] || { label: type || '—', color: 'text-gray-600 bg-gray-50 border-gray-200' }
}

function fmtDate(d) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-KE', { day: '2-digit', month: 'short', year: 'numeric' })
}

async function reload() {
  await store.fetchLayers()
}

function onLayerCreated() {
  showAddLayer.value = false
}

function openUpload(layer) {
  uploadTarget.value = { id: layer.id, title: layer.title || layer.name }
}

function onUploaded() {
  uploadTarget.value = null
}

function askDelete(layer) {
  deleteError.value = ''
  confirmDelete.value = layer
}

async function doDelete() {
  if (!confirmDelete.value) return
  deleteError.value = ''
  try {
    await store.removeLayer(confirmDelete.value.id)
    if (pagedLayers.value.length === 0 && page.value > 0) page.value--
    confirmDelete.value = null
  } catch (err) {
    deleteError.value = err.message || 'Delete failed.'
  }
}

function viewParcels(layer) {
  router.push({ path: '/parcels', query: { layer: layer.id } })
}

function openConfig() {
  store.initParcelsLayerFromStorage()
  configLayerId.value = store.parcelsLayerId || ''
  showConfig.value = true
}

function saveConfig() {
  if (configLayerId.value) store.setParcelsLayerId(configLayerId.value)
  showConfig.value = false
}

function onSizeChange() { page.value = 0 }
function prev() { if (page.value > 0) page.value-- }
function next() { if (page.value < totalPages.value - 1) page.value++ }

onMounted(async () => {
  store.initParcelsLayerFromStorage()
  await reload()
})
</script>

<template>
  <div class="p-6 space-y-5">

    <!-- Header -->
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-xl font-bold text-gray-800">Data Layers</h1>
        <p class="text-sm text-gray-500 mt-0.5">GIS layers owned by this institution — upload and manage spatial data</p>
      </div>
      <div class="flex items-center gap-2">
        <button
          @click="reload"
          :disabled="store.layersLoading"
          class="flex items-center gap-1.5 text-sm font-medium text-gray-600 border border-gray-200 px-3 py-2 rounded-lg hover:bg-gray-50 disabled:opacity-40"
        >
          <RefreshCw class="w-4 h-4" :class="{ 'animate-spin': store.layersLoading }" />
          Refresh
        </button>
        <button
          @click="openConfig"
          class="flex items-center gap-1.5 text-sm font-medium text-gray-600 border border-gray-200 px-3 py-2 rounded-lg hover:bg-gray-50"
        >
          <Settings class="w-4 h-4" />
          Configure
        </button>
        <button
          @click="showAddLayer = true"
          class="flex items-center gap-2 bg-primary-500 text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-primary-600"
        >
          <Plus class="w-4 h-4" />
          Add Layer
        </button>
      </div>
    </div>

    <!-- Finance layer notice -->
    <div v-if="store.parcelsLayerId" class="flex items-center gap-2 text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-4 py-2.5">
      <CheckCircle2 class="w-4 h-4 flex-shrink-0 text-amber-600" />
      <span>Finance layer is configured. <button @click="openConfig" class="ml-1 font-semibold underline hover:text-amber-900">Change</button></span>
    </div>
    <div v-else-if="!store.layersLoading" class="flex items-center gap-2 text-sm bg-gray-50 border border-gray-200 text-gray-600 rounded-lg px-4 py-2.5">
      <AlertTriangle class="w-4 h-4 flex-shrink-0 text-amber-500" />
      <span>No finance layer configured. <button @click="openConfig" class="font-semibold underline hover:text-gray-800">Configure</button> to select which layer powers parcel data.</span>
    </div>

    <!-- Loading skeletons -->
    <div v-if="store.layersLoading" class="grid gap-3">
      <div v-for="i in 3" :key="i" class="animate-pulse bg-white rounded-lg border border-gray-100 h-20" />
    </div>

    <!-- Empty state -->
    <div v-else-if="!store.layers.length" class="bg-white rounded-xl border border-gray-100 p-12 text-center shadow-sm">
      <Layers class="w-10 h-10 text-gray-300 mx-auto mb-3" />
      <p class="text-gray-600 font-semibold mb-1">No layers yet</p>
      <p class="text-gray-400 text-sm mb-5">Create a layer to start uploading parcel boundaries or spatial data.</p>
      <button @click="showAddLayer = true" class="inline-flex items-center gap-2 bg-primary-500 text-white text-sm font-semibold px-5 py-2.5 rounded-lg hover:bg-primary-600">
        <Plus class="w-4 h-4" />
        Create Your First Layer
      </button>
    </div>

    <!-- Layers table card -->
    <div v-else class="bg-white rounded-lg shadow-sm border border-gray-100 overflow-hidden">

      <!-- Pagination bar — top of table -->
      <div class="flex items-center justify-between px-4 py-2.5 border-b border-gray-100 bg-gray-50/60">
        <span class="text-sm text-gray-500">
          {{ store.layers.length }} layer{{ store.layers.length !== 1 ? 's' : '' }} · Page {{ page + 1 }} of {{ totalPages }}
        </span>
        <div class="flex items-center gap-3">
          <div class="flex items-center gap-1.5">
            <span class="text-xs text-gray-400">Rows per page</span>
            <select
              v-model="size"
              @change="onSizeChange"
              class="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-primary-400"
            >
              <option v-for="opt in PAGE_SIZE_OPTIONS" :key="opt" :value="opt">{{ opt }}</option>
            </select>
          </div>
          <div class="flex gap-1">
            <button @click="prev" :disabled="page === 0" class="p-1.5 rounded hover:bg-gray-100 disabled:opacity-40">
              <ChevronLeft class="w-4 h-4" />
            </button>
            <button @click="next" :disabled="page >= totalPages - 1" class="p-1.5 rounded hover:bg-gray-100 disabled:opacity-40">
              <ChevronRight class="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <table class="w-full text-sm">
        <thead class="bg-gray-50 border-b border-gray-100">
          <tr>
            <th class="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Layer</th>
            <th class="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Geometry</th>
            <th class="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase hidden md:table-cell">Internal Name</th>
            <th class="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase hidden lg:table-cell">Created</th>
            <th class="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-gray-50">
          <tr
            v-for="layer in pagedLayers"
            :key="layer.id"
            class="hover:bg-gray-50 transition-colors"
            :class="{ 'bg-amber-50/40': layer.id === store.parcelsLayerId }"
          >
            <td class="px-4 py-3">
              <div class="flex items-center gap-3">
                <div class="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                  :class="layer.id === store.parcelsLayerId ? 'bg-amber-100' : 'bg-primary-50'">
                  <Layers class="w-4 h-4" :class="layer.id === store.parcelsLayerId ? 'text-amber-600' : 'text-primary-500'" />
                </div>
                <div>
                  <div class="flex items-center gap-2 leading-tight">
                    <p class="font-semibold text-gray-800">{{ layer.title || layer.name }}</p>
                    <span v-if="layer.id === store.parcelsLayerId"
                      class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700 border border-amber-200">
                      <CheckCircle2 class="w-3 h-3" />
                      Finance Layer
                    </span>
                  </div>
                  <p class="text-xs text-gray-400 font-mono truncate max-w-[180px]">{{ layer.id }}</p>
                </div>
              </div>
            </td>
            <td class="px-4 py-3">
              <span class="inline-block px-2 py-0.5 rounded-full text-xs font-semibold border" :class="geomMeta(layer.geometryType).color">
                {{ geomMeta(layer.geometryType).label }}
              </span>
            </td>
            <td class="px-4 py-3 font-mono text-xs text-gray-500 hidden md:table-cell">{{ layer.name || '—' }}</td>
            <td class="px-4 py-3 text-xs text-gray-400 hidden lg:table-cell">
              {{ fmtDate(layer.dateCreated || layer.date_created || layer.createdAt) }}
            </td>
            <td class="px-4 py-3">
              <div class="flex items-center justify-end gap-1.5">
                <button @click="viewParcels(layer)" title="View features"
                  class="flex items-center gap-1 text-xs text-primary-600 font-medium border border-primary-200 bg-primary-50 hover:bg-primary-100 px-2.5 py-1.5 rounded-lg transition-colors">
                  <Eye class="w-3.5 h-3.5" /> View
                </button>
                <button @click="openUpload(layer)" title="Upload data"
                  class="flex items-center gap-1 text-xs text-emerald-700 font-medium border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg transition-colors">
                  <UploadCloud class="w-3.5 h-3.5" /> Upload
                </button>
                <button @click="askDelete(layer)" title="Delete"
                  class="flex items-center gap-1 text-xs text-red-500 font-medium border border-red-100 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-lg transition-colors">
                  <Trash2 class="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

  </div>

  <AddLayerModal v-if="showAddLayer" @close="showAddLayer = false" @created="onLayerCreated" />

  <UploadParcelsModal v-if="uploadTarget" :layer-id="uploadTarget.id" :layer-title="uploadTarget.title"
    @close="uploadTarget = null" @uploaded="onUploaded" />

  <!-- Configure Finance Layer dialog -->
  <teleport v-if="showConfig" to="body">
    <div class="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-md p-6 space-y-5">
        <div class="flex items-start gap-3">
          <div class="w-10 h-10 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0">
            <Settings class="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <h3 class="font-bold text-gray-800 text-base">Finance Layer Configuration</h3>
            <p class="text-sm text-gray-500 mt-0.5">Select which GIS layer powers parcel data, credit computations, and finance analytics.</p>
          </div>
        </div>
        <div class="space-y-1.5">
          <label class="text-sm font-semibold text-gray-700">Parcels Layer</label>
          <select v-model="configLayerId"
            class="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary-400 bg-white">
            <option value="">— Select a layer —</option>
            <option v-for="layer in store.layers" :key="layer.id" :value="layer.id">
              {{ layer.title || layer.name }}<template v-if="layer.geometryType"> · {{ layer.geometryType }}</template>
            </option>
          </select>
          <p v-if="!store.layers.length" class="text-xs text-amber-600">No layers found. Add a layer first.</p>
          <p v-else-if="configLayerId" class="text-xs text-gray-400 font-mono">{{ configLayerId }}</p>
        </div>
        <div class="flex gap-3 pt-1">
          <button @click="showConfig = false" class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2.5 rounded-lg hover:bg-gray-50">Cancel</button>
          <button @click="saveConfig" :disabled="!configLayerId" class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2.5 rounded-lg hover:bg-primary-600 disabled:opacity-40">
            Save Configuration
          </button>
        </div>
      </div>
    </div>
  </teleport>

  <!-- Delete confirmation -->
  <teleport v-if="confirmDelete" to="body">
    <div class="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <div class="flex items-start gap-3">
          <div class="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center flex-shrink-0">
            <AlertTriangle class="w-5 h-5 text-red-500" />
          </div>
          <div>
            <h3 class="font-bold text-gray-800">Delete Layer?</h3>
            <p class="text-sm text-gray-500 mt-1">
              "<span class="font-semibold text-gray-700">{{ confirmDelete.title || confirmDelete.name }}</span>" and all its features will be permanently removed.
            </p>
          </div>
        </div>
        <p v-if="deleteError" class="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{{ deleteError }}</p>
        <div class="flex gap-3 pt-1">
          <button @click="confirmDelete = null; deleteError = ''" class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2 rounded-lg hover:bg-gray-50">Cancel</button>
          <button @click="doDelete" :disabled="store.layersSaving"
            class="flex-1 bg-red-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-red-600 disabled:opacity-50 flex items-center justify-center gap-2">
            <Loader v-if="store.layersSaving" class="w-4 h-4 animate-spin" />
            {{ store.layersSaving ? 'Deleting…' : 'Yes, Delete' }}
          </button>
        </div>
      </div>
    </div>
  </teleport>
</template>
