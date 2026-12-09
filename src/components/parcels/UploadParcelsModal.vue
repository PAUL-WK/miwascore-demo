<script setup>
import { ref, computed } from 'vue'
import { X, UploadCloud, FileText, CheckCircle, AlertCircle, Loader } from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'

const props = defineProps({ layerId: { type: String, default: null }, layerTitle: { type: String, default: 'Parcels' } })
const emit  = defineEmits(['close', 'uploaded'])
const store = useFarmerStore()

const file       = ref(null)
const mode       = ref('append')   // 'append' | 'replace'
const isDragging = ref(false)
const phase      = ref('idle')     // idle | uploading | syncing | done | error
const resultMsg  = ref('')
const errMsg     = ref('')

const ACCEPTED = ['.json', '.geojson', '.zip', '.kml']

const fileLabel = computed(() => {
  if (!file.value) return null
  const kb = (file.value.size / 1024).toFixed(1)
  return `${file.value.name}  (${kb} KB)`
})

function onFileInput(e) {
  const f = e.target.files?.[0]
  if (f) setFile(f)
}

function onDrop(e) {
  isDragging.value = false
  const f = e.dataTransfer.files?.[0]
  if (f) setFile(f)
}

function setFile(f) {
  const ext = '.' + f.name.split('.').pop().toLowerCase()
  if (!ACCEPTED.includes(ext)) {
    errMsg.value = `Unsupported format. Use: ${ACCEPTED.join(', ')}`
    return
  }
  errMsg.value = ''
  file.value = f
}

function clear() { file.value = null; phase.value = 'idle'; resultMsg.value = ''; errMsg.value = '' }

async function upload() {
  if (!file.value) return
  errMsg.value = ''
  phase.value = 'uploading'
  try {
    const targetLayer = props.layerId || store.parcelsLayerId
    await store.uploadLayerFile(targetLayer, file.value, mode.value)
    phase.value = 'done'
    resultMsg.value = `Import complete. ${store.features.length} feature${store.features.length !== 1 ? 's' : ''} now in layer.`
    emit('uploaded')
  } catch (err) {
    phase.value = 'error'
    errMsg.value = err.message || 'Upload failed.'
  }
}
</script>

<template>
  <teleport to="body">
    <div class="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-md flex flex-col">

        <!-- Header -->
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div class="flex items-center gap-2">
            <UploadCloud class="w-5 h-5 text-primary-500" />
            <h2 class="text-base font-bold text-gray-800">Upload to "{{ props.layerTitle }}"</h2>
          </div>
          <button @click="emit('close')" class="text-gray-400 hover:text-gray-600">
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Body -->
        <div class="px-6 py-5 space-y-5">

          <!-- Drop zone -->
          <div
            v-if="!file"
            class="border-2 border-dashed rounded-xl p-8 text-center transition-colors"
            :class="isDragging ? 'border-primary-400 bg-primary-50' : 'border-gray-200 hover:border-gray-300'"
            @dragover.prevent="isDragging = true"
            @dragleave="isDragging = false"
            @drop.prevent="onDrop"
          >
            <UploadCloud class="w-8 h-8 text-gray-300 mx-auto mb-2" />
            <p class="text-sm text-gray-600 font-medium">Drag & drop your file here</p>
            <p class="text-xs text-gray-400 mt-1 mb-3">GeoJSON · Shapefile (.zip) · KML</p>
            <label class="cursor-pointer">
              <span class="text-sm bg-primary-500 text-white px-4 py-1.5 rounded-lg hover:bg-primary-600 font-medium">
                Browse File
              </span>
              <input type="file" class="hidden" :accept="ACCEPTED.join(',')" @change="onFileInput" />
            </label>
          </div>

          <!-- File selected -->
          <div v-else class="flex items-center gap-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
            <FileText class="w-8 h-8 text-primary-400 flex-shrink-0" />
            <div class="flex-1 min-w-0">
              <p class="text-sm font-medium text-gray-700 truncate">{{ file.name }}</p>
              <p class="text-xs text-gray-400">{{ (file.size / 1024).toFixed(1) }} KB</p>
            </div>
            <button @click="clear" class="text-gray-400 hover:text-gray-600 flex-shrink-0" title="Remove file">
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Import mode -->
          <div v-if="file">
            <p class="text-xs font-semibold text-gray-600 mb-2">Import mode</p>
            <div class="grid grid-cols-2 gap-2">
              <button
                @click="mode = 'append'"
                class="px-3 py-2 rounded-lg border text-sm font-medium transition-colors"
                :class="mode === 'append'
                  ? 'border-primary-400 bg-primary-50 text-primary-700'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-50'"
              >
                Append
                <span class="block text-xs font-normal mt-0.5 text-gray-400">Add to existing features</span>
              </button>
              <button
                @click="mode = 'replace'"
                class="px-3 py-2 rounded-lg border text-sm font-medium transition-colors"
                :class="mode === 'replace'
                  ? 'border-amber-400 bg-amber-50 text-amber-700'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-50'"
              >
                Replace
                <span class="block text-xs font-normal mt-0.5 text-gray-400">Clear layer first</span>
              </button>
            </div>
            <p v-if="mode === 'replace'" class="text-xs text-amber-600 mt-1.5 flex items-center gap-1">
              <AlertCircle class="w-3.5 h-3.5" /> This will delete all existing features in the layer.
            </p>
          </div>

          <!-- Progress / result -->
          <div v-if="phase === 'uploading' || phase === 'syncing'" class="flex items-center gap-2 text-sm text-primary-600">
            <Loader class="w-4 h-4 animate-spin" />
            {{ phase === 'uploading' ? 'Uploading to GIS layer…' : 'Syncing feature lookup…' }}
          </div>
          <div v-if="phase === 'done'" class="flex items-center gap-2 text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2">
            <CheckCircle class="w-4 h-4" /> {{ resultMsg }}
          </div>
          <p v-if="errMsg" class="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{{ errMsg }}</p>
        </div>

        <!-- Footer -->
        <div class="px-6 py-4 border-t border-gray-100 flex gap-3">
          <button @click="emit('close')" class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2 rounded-lg hover:bg-gray-50">
            {{ phase === 'done' ? 'Close' : 'Cancel' }}
          </button>
          <button
            v-if="phase !== 'done'"
            @click="upload"
            :disabled="!file || phase === 'uploading' || phase === 'syncing'"
            class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Loader v-if="phase === 'uploading' || phase === 'syncing'" class="w-4 h-4 animate-spin" />
            {{ phase === 'uploading' || phase === 'syncing' ? 'Importing…' : 'Import' }}
          </button>
        </div>
      </div>
    </div>
  </teleport>
</template>
