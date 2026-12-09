<script setup>
import { ref, reactive, onMounted, onUnmounted, watch } from 'vue'
import { X, MapPin, Loader, Trash2, RotateCcw } from 'lucide-vue-next'
import { Map as OlMap, View } from 'ol'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { Draw, Modify, Snap } from 'ol/interaction'
import { Style, Fill, Stroke, Circle } from 'ol/style'
import { fromLonLat, toLonLat } from 'ol/proj'
import { getArea } from 'ol/sphere'
import 'ol/ol.css'
import { useFarmerStore } from '@/stores/farmerStore'
import { DEMO_MODE } from '@/demo/mockServer.js'
import { demoContextLayers, DEMO_CENTER } from '@/demo/basemap.js'
import { createBasemapLayers, setBasemap } from '@/components/map/basemaps.js'
import BasemapPicker from '@/components/map/BasemapPicker.vue'
const bm = ref('satellite')
const bmLayers = createBasemapLayers(bm.value)
watch(bm, k => setBasemap(bmLayers, k))

const props = defineProps({ farmerId: { type: String, required: true } })
const emit  = defineEmits(['close', 'created'])
const store = useFarmerStore()

const errMsg   = ref('')
const drawnArea = ref(null)

const form = reactive({
  parcelName: '',
  county: '', subCounty: '', ward: '',
  plantingDate: '', expectedHarvestDate: '',
  soilType: '', landTenureType: '',
  ratoonCycleNumber: 0,
  notes: '',
})

let olMap = null
let vectorSource = null
let drawInteraction = null

function buildStyle() {
  return new Style({
    fill:   new Fill({ color: 'rgba(99,102,241,0.15)' }),
    stroke: new Stroke({ color: '#6366f1', width: 2.5 }),
    image:  new Circle({ radius: 5, fill: new Fill({ color: '#6366f1' }), stroke: new Stroke({ color: '#fff', width: 1.5 }) }),
  })
}

onMounted(() => {
  vectorSource = new VectorSource()
  const vectorLayer = new VectorLayer({ source: vectorSource, style: buildStyle() })

  olMap = new OlMap({
    target: 'parcel-map',
    layers: [...Object.values(bmLayers), ...(DEMO_MODE ? demoContextLayers() : []), vectorLayer],
    view: new View({ center: fromLonLat(DEMO_MODE ? DEMO_CENTER : [34.75, 0.3]), zoom: 13 }),
  })

  startDraw()
})

onUnmounted(() => {
  olMap?.setTarget(null)
})

function startDraw() {
  if (drawInteraction) olMap.removeInteraction(drawInteraction)
  drawInteraction = new Draw({ source: vectorSource, type: 'Polygon' })
  drawInteraction.on('drawend', (e) => {
    const geom = e.feature.getGeometry()
    const areaM2 = getArea(geom)
    drawnArea.value = (areaM2 / 10000).toFixed(2)
    olMap.removeInteraction(drawInteraction)
    const modify = new Modify({ source: vectorSource })
    const snap   = new Snap({ source: vectorSource })
    olMap.addInteraction(modify)
    olMap.addInteraction(snap)
  })
  olMap.addInteraction(drawInteraction)
}

function clearDraw() {
  vectorSource.clear()
  drawnArea.value = null
  olMap.getInteractions().getArray()
    .filter(i => i instanceof Modify || i instanceof Snap)
    .forEach(i => olMap.removeInteraction(i))
  startDraw()
}

function getBoundaryGeoJSON() {
  const features = vectorSource.getFeatures()
  if (!features.length) return null
  const geom = features[0].getGeometry()
  const coords4326 = geom.getCoordinates()[0].map(c => toLonLat(c))
  // Ensure ring is closed
  if (coords4326[0][0] !== coords4326[coords4326.length - 1][0]) {
    coords4326.push(coords4326[0])
  }
  return { type: 'Polygon', coordinates: [coords4326] }
}

async function submit() {
  errMsg.value = ''
  if (!form.parcelName) { errMsg.value = 'Parcel name is required.'; return }
  const boundary = getBoundaryGeoJSON()
  if (!boundary) { errMsg.value = 'Please draw the parcel boundary on the map.'; return }

  try {
    const parcel = await store.registerParcel({
      farmerId: props.farmerId,
      parcelName: form.parcelName,
      county: form.county || undefined,
      subCounty: form.subCounty || undefined,
      ward: form.ward || undefined,
      plantingDate: form.plantingDate || undefined,
      expectedHarvestDate: form.expectedHarvestDate || undefined,
      soilType: form.soilType || undefined,
      landTenureType: form.landTenureType || undefined,
      ratoonCycleNumber: form.ratoonCycleNumber || 0,
      notes: form.notes || undefined,
      boundary: { type: 'Polygon', coordinates: [boundary.coordinates[0]] },
    })
    emit('created', parcel)
  } catch (err) {
    errMsg.value = err.message || 'Failed to register parcel.'
  }
}
</script>

<template>
  <teleport to="body">
    <div class="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[92vh] flex flex-col">

        <!-- Header -->
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
          <div class="flex items-center gap-2">
            <MapPin class="w-5 h-5 text-primary-500" />
            <h2 class="text-base font-bold text-gray-800">Register Parcel</h2>
          </div>
          <button @click="emit('close')" class="text-gray-400 hover:text-gray-600"><X class="w-5 h-5" /></button>
        </div>

        <!-- Body -->
        <div class="overflow-y-auto flex-1 px-6 py-5 space-y-5">

          <!-- Map -->
          <div>
            <div class="flex items-center justify-between mb-2">
              <p class="text-xs font-bold text-gray-600 uppercase tracking-wide">Draw Field Boundary</p>
              <div class="flex items-center gap-3">
                <span v-if="drawnArea" class="text-xs text-primary-600 font-semibold">{{ drawnArea }} ha</span>
                <button v-if="drawnArea" @click="clearDraw" class="flex items-center gap-1 text-xs text-red-500 hover:text-red-700">
                  <RotateCcw class="w-3.5 h-3.5" /> Redraw
                </button>
              </div>
            </div>
            <p class="text-xs text-gray-400 mb-2">Click on the map to place boundary points. Double-click to finish.</p>
            <div class="relative"><div id="parcel-map" class="w-full h-64 rounded-lg border border-gray-200 overflow-hidden" /><BasemapPicker v-model="bm" /></div>
          </div>

          <!-- Fields -->
          <div class="grid grid-cols-2 gap-4">
            <div class="col-span-2">
              <label class="block text-xs font-semibold text-gray-600 mb-1">Parcel Name <span class="text-red-500">*</span></label>
              <input v-model="form.parcelName" type="text" placeholder="North Field A" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">County</label>
              <input v-model="form.county" type="text" placeholder="Kakamega" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Sub-County</label>
              <input v-model="form.subCounty" type="text" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Planting Date</label>
              <input v-model="form.plantingDate" type="date" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Expected Harvest</label>
              <input v-model="form.expectedHarvestDate" type="date" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Soil Type</label>
              <select v-model="form.soilType" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400">
                <option value="">Select…</option>
                <option value="Clay">Clay</option>
                <option value="Sandy Clay">Sandy Clay</option>
                <option value="Loam">Loam</option>
                <option value="Sandy Loam">Sandy Loam</option>
                <option value="Silt Loam">Silt Loam</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Land Tenure</label>
              <select v-model="form.landTenureType" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400">
                <option value="">Select…</option>
                <option value="OWNED">Owned (Title Deed)</option>
                <option value="LEASED">Leased</option>
                <option value="FAMILY">Family Land</option>
                <option value="COMMUNAL">Communal</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-gray-600 mb-1">Ratoon Cycle No.</label>
              <input v-model.number="form.ratoonCycleNumber" type="number" min="0" placeholder="0 = Plant Cane" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
            <div class="col-span-2">
              <label class="block text-xs font-semibold text-gray-600 mb-1">Notes</label>
              <textarea v-model="form.notes" rows="2" class="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400" />
            </div>
          </div>

          <p v-if="errMsg" class="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{{ errMsg }}</p>
        </div>

        <!-- Footer -->
        <div class="px-6 py-4 border-t border-gray-100 flex gap-3 flex-shrink-0">
          <button @click="emit('close')" class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2 rounded-lg hover:bg-gray-50">Cancel</button>
          <button @click="submit" :disabled="store.isSaving" class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600 disabled:opacity-50 flex items-center justify-center gap-2">
            <Loader v-if="store.isSaving" class="w-4 h-4 animate-spin" />
            {{ store.isSaving ? 'Saving…' : 'Register Parcel' }}
          </button>
        </div>
      </div>
    </div>
  </teleport>
</template>
