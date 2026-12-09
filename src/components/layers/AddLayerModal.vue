<script setup>
import { ref } from 'vue'
import { X, Layers, Loader } from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'

const emit  = defineEmits(['close', 'created'])
const store = useFarmerStore()

const form = ref({ name: '', title: '', geometryType: 'Polygon' })
const errMsg = ref('')

const GEOMETRY_TYPES = ['Polygon', 'MultiPolygon', 'Point', 'MultiPoint', 'LineString', 'MultiLineString']

function slugify(v) {
  return v.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')
}

function onTitleInput() {
  if (!form.value.name || form.value.name === slugify(form.value.title.slice(0, -1))) {
    form.value.name = slugify(form.value.title)
  }
}

async function save() {
  errMsg.value = ''
  if (!form.value.title.trim()) { errMsg.value = 'Title is required.'; return }
  if (!form.value.name.trim())  { errMsg.value = 'Name is required.'; return }
  try {
    const layer = await store.addLayer({
      name: form.value.name.trim(),
      title: form.value.title.trim(),
      geometryType: form.value.geometryType,
    })
    emit('created', layer)
  } catch (err) {
    errMsg.value = err.message || 'Failed to create layer.'
  }
}
</script>

<template>
  <teleport to="body">
    <div class="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-sm flex flex-col">

        <!-- Header -->
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div class="flex items-center gap-2">
            <Layers class="w-5 h-5 text-primary-500" />
            <h2 class="text-base font-bold text-gray-800">New Layer</h2>
          </div>
          <button @click="emit('close')" class="text-gray-400 hover:text-gray-600">
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Body -->
        <div class="px-6 py-5 space-y-4">

          <!-- Title -->
          <div>
            <label class="block text-xs font-semibold text-gray-600 mb-1">Display Title <span class="text-red-400">*</span></label>
            <input
              v-model="form.title"
              @input="onTitleInput"
              type="text"
              placeholder="e.g. Farm Boundaries 2024"
              class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
            />
          </div>

          <!-- Name (slug) -->
          <div>
            <label class="block text-xs font-semibold text-gray-600 mb-1">
              Internal Name <span class="text-red-400">*</span>
              <span class="text-gray-400 font-normal ml-1">(lowercase, underscores)</span>
            </label>
            <input
              v-model="form.name"
              type="text"
              placeholder="e.g. farm_boundaries_2024"
              class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-400"
            />
          </div>

          <!-- Geometry Type -->
          <div>
            <label class="block text-xs font-semibold text-gray-600 mb-1">Geometry Type <span class="text-red-400">*</span></label>
            <select
              v-model="form.geometryType"
              class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400 bg-white"
            >
              <option v-for="t in GEOMETRY_TYPES" :key="t" :value="t">{{ t }}</option>
            </select>
          </div>

          <p v-if="errMsg" class="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{{ errMsg }}</p>
        </div>

        <!-- Footer -->
        <div class="px-6 py-4 border-t border-gray-100 flex gap-3">
          <button
            @click="emit('close')"
            class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2 rounded-lg hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            @click="save"
            :disabled="store.layersSaving"
            class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Loader v-if="store.layersSaving" class="w-4 h-4 animate-spin" />
            {{ store.layersSaving ? 'Creating…' : 'Create Layer' }}
          </button>
        </div>

      </div>
    </div>
  </teleport>
</template>
