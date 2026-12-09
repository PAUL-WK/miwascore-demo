import { defineStore } from 'pinia'
import { ref } from 'vue'
import { farmerService } from '@/services/farmerService'
import { useAuthStore } from '@/stores/authStore'

export const useFarmerStore = defineStore('farmer', () => {
  const farmers        = ref([])
  const selectedFarmer = ref(null)
  const farmerParcels  = ref([])
  const totalElements  = ref(0)
  const totalPages     = ref(1)
  const isLoading      = ref(false)
  const isSaving       = ref(false)
  const error          = ref(null)

  // GIS layer data (full GeoJSON with all attributes)
  const layerData        = ref({ type: 'FeatureCollection', features: [] })
  const layerDataCount   = ref(0)
  const layerDataLoading = ref(false)

  // GIS feature lookup state (lightweight, for farmer assignments)
  const features          = ref([])      // GisFeatureLookupResponse[]
  const featuresLoading   = ref(false)
  const featureFarmers    = ref([])      // assignments for a single viewed parcel
  const farmerAssignments = ref([])      // assignments for the selected farmer

  // All layers for the current bank client
  const layers        = ref([])
  const layersSaving  = ref(false)

  // Per-bank parcels layer (resolved on first use, stored in localStorage)
  const parcelsLayerId  = ref(null)
  const layersLoading   = ref(false)

  function getClientId() {
    return useAuthStore().currentClient?.id
  }

  async function fetchFarmers({ page = 0, size = 20, search = '' } = {}) {
    isLoading.value = true
    error.value = null
    try {
      const result = search
        ? await farmerService.searchFarmers(search, { page, size })
        : await farmerService.listFarmers({ page, size })
      farmers.value = result.content
      totalElements.value = result.totalElements
      totalPages.value = result.totalPages
    } catch (err) {
      error.value = err.message
    } finally {
      isLoading.value = false
    }
  }

  async function fetchFarmer(id) {
    isLoading.value = true
    error.value = null
    try {
      selectedFarmer.value = await farmerService.getFarmer(id)
    } catch (err) {
      error.value = err.message
    } finally {
      isLoading.value = false
    }
  }

  async function fetchFarmerParcels(farmerId) {
    try {
      farmerParcels.value = await farmerService.getFarmerParcels(farmerId)
    } catch (err) {
      error.value = err.message
    }
  }

  async function registerFarmer(payload) {
    isSaving.value = true
    error.value = null
    try {
      const clientId = getClientId()
      const farmer = await farmerService.createFarmer(clientId, payload)
      farmers.value.unshift(farmer)
      totalElements.value++
      return farmer
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  async function registerParcel(payload) {
    isSaving.value = true
    error.value = null
    try {
      const clientId = getClientId()
      const parcel = await farmerService.createParcel(clientId, payload)
      farmerParcels.value.unshift(parcel)
      return parcel
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  async function submitLoan(payload) {
    isSaving.value = true
    error.value = null
    try {
      const result = await farmerService.submitLoanApplication(payload)
      return result
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  // ── Layer management ──────────────────────────────────────────────────

  async function fetchLayers() {
    const clientId = getClientId()
    if (!clientId) return
    layersLoading.value = true
    error.value = null
    try {
      layers.value = await farmerService.listClientLayers(clientId)
    } catch (err) {
      error.value = err.message
    } finally {
      layersLoading.value = false
    }
  }

  async function addLayer(payload) {
    const clientId = getClientId()
    if (!clientId) throw new Error('No active client.')
    layersSaving.value = true
    error.value = null
    try {
      const newLayer = await farmerService.createLayer({ ...payload, client: clientId })
      layers.value = [newLayer, ...layers.value]
      return newLayer
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      layersSaving.value = false
    }
  }

  async function removeLayer(layerId) {
    layersSaving.value = true
    error.value = null
    try {
      await farmerService.deleteLayer(layerId)
      layers.value = layers.value.filter(l => l.id !== layerId)
      // Clear parcels layer cache if it was this layer
      if (parcelsLayerId.value === layerId) {
        const clientId = getClientId()
        if (clientId) localStorage.removeItem(`financePortal_parcelsLayer_${clientId}`)
        parcelsLayerId.value = null
      }
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      layersSaving.value = false
    }
  }

  // ── Layer resolution ──────────────────────────────────────────────────

  function setParcelsLayerId(layerId) {
    const clientId = getClientId()
    parcelsLayerId.value = layerId
    if (clientId) {
      localStorage.setItem(`financePortal_parcelsLayer_${clientId}`, layerId)
    }
  }

  // Read stored configuration without auto-creating anything
  function initParcelsLayerFromStorage() {
    if (parcelsLayerId.value) return
    const clientId = getClientId()
    if (!clientId) return
    const cached = localStorage.getItem(`financePortal_parcelsLayer_${clientId}`)
    if (cached) parcelsLayerId.value = cached
  }

  async function resolveOrCreateParcelsLayer() {
    const clientId = getClientId()
    if (!clientId) return null

    // Return cached value immediately if already resolved this session
    if (parcelsLayerId.value) return parcelsLayerId.value

    // Check localStorage (persists across sessions, per bank)
    const storageKey = `financePortal_parcelsLayer_${clientId}`
    const cached = localStorage.getItem(storageKey)
    if (cached) {
      parcelsLayerId.value = cached
      return cached
    }

    layersLoading.value = true
    error.value = null
    try {
      const layers = await farmerService.listClientLayers(clientId)
      const found = (layers || []).find(l =>
        l.name?.toLowerCase().includes('parcel') ||
        l.title?.toLowerCase().includes('parcel')
      )

      if (found) {
        parcelsLayerId.value = found.id
        localStorage.setItem(storageKey, found.id)
        return found.id
      }

      // No parcels layer yet — create one for this bank
      const newLayer = await farmerService.createLayer({
        name: 'parcels',
        title: 'Parcels',
        geometryType: 'Polygon',
        client: clientId,
      })
      parcelsLayerId.value = newLayer.id
      localStorage.setItem(storageKey, newLayer.id)
      return newLayer.id
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      layersLoading.value = false
    }
  }

  // ── GIS feature actions ───────────────────────────────────────────────

  async function fetchLayerData(layerId, { page = 0, size = 50, cqlFilter = null } = {}) {
    const id = layerId || parcelsLayerId.value
    if (!id) return
    layerDataLoading.value = true
    error.value = null
    try {
      const [data, count] = await Promise.all([
        farmerService.getLayerData(id, { page, size, cqlFilter }),
        farmerService.getLayerDataCount(id, cqlFilter),
      ])
      layerData.value = data
      layerDataCount.value = count
    } catch (err) {
      error.value = err.message
    } finally {
      layerDataLoading.value = false
    }
  }

  async function fetchFeatures(layerId) {
    const id = layerId || parcelsLayerId.value
    if (!id) return
    featuresLoading.value = true
    error.value = null
    try {
      features.value = await farmerService.getFeatures(id)
    } catch (err) {
      error.value = err.message
    } finally {
      featuresLoading.value = false
    }
  }

  async function syncFeatures(layerId) {
    const id = layerId || parcelsLayerId.value
    if (!id) return {}
    isSaving.value = true
    error.value = null
    try {
      const result = await farmerService.syncFeatures(id)
      await fetchFeatures(id)
      return result
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  async function uploadLayerFile(layerId, file, mode = 'append') {
    const id = layerId || parcelsLayerId.value
    if (!id) throw new Error('No parcels layer configured for this institution.')
    isSaving.value = true
    error.value = null
    try {
      const result = await farmerService.uploadLayerFile(id, file, mode)
      // Sync so the DB service feature lookup reflects the new features
      await farmerService.syncFeatures(id)
      await fetchFeatures(id)
      return result
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  async function fetchFeatureFarmers(featureId) {
    try {
      featureFarmers.value = await farmerService.getFeatureFarmers(featureId)
    } catch (err) {
      error.value = err.message
    }
  }

  async function fetchFarmerAssignments(farmerId) {
    try {
      farmerAssignments.value = await farmerService.getFarmerAssignments(farmerId)
    } catch (err) {
      error.value = err.message
    }
  }

  async function assignFeatureToFarmer(farmerId, payload) {
    isSaving.value = true
    error.value = null
    try {
      const result = await farmerService.assignFeature(farmerId, payload)
      return result
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  async function assignFeaturesBulk(farmerId, assignments) {
    isSaving.value = true
    error.value = null
    try {
      return await farmerService.assignFeaturesBulk(farmerId, assignments)
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  // ── Farmer bulk import ────────────────────────────────────────────────

  async function prepareFarmerImport(file) {
    try {
      return await farmerService.prepareFarmerImport(file)
    } catch (err) {
      error.value = err.message
      throw err
    }
  }

  async function saveFarmerImport(items, plotAssignments = {}) {
    isSaving.value = true
    error.value = null
    try {
      const clientId = getClientId()
      const created = await farmerService.saveFarmerImport(clientId, items)
      // Assign matched plots
      for (const farmer of created) {
        const key = farmer.nationalId || farmer.phoneNumber
        const assignment = plotAssignments[key]
        if (assignment) {
          await farmerService.assignFeature(farmer.id, assignment)
        }
      }
      return created
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  function resetForClientSwitch() {
    farmers.value = []
    selectedFarmer.value = null
    farmerParcels.value = []
    totalElements.value = 0
    totalPages.value = 1
    layerData.value = { type: 'FeatureCollection', features: [] }
    layerDataCount.value = 0
    features.value = []
    featureFarmers.value = []
    farmerAssignments.value = []
    parcelsLayerId.value = null
    error.value = null
  }

  return {
    farmers, selectedFarmer, farmerParcels,
    totalElements, totalPages,
    isLoading, isSaving, error,
    // layers management
    layers, layersLoading, layersSaving,
    fetchLayers, addLayer, removeLayer,
    // full GIS layer data (all attributes)
    layerData, layerDataCount, layerDataLoading,
    fetchLayerData,
    // features + parcels layer
    features, featuresLoading, featureFarmers, farmerAssignments,
    parcelsLayerId,
    // actions
    fetchFarmers, fetchFarmer, fetchFarmerParcels,
    registerFarmer, registerParcel, submitLoan,
    setParcelsLayerId, initParcelsLayerFromStorage, resolveOrCreateParcelsLayer,
    fetchFeatures, syncFeatures, uploadLayerFile,
    fetchFeatureFarmers, fetchFarmerAssignments,
    assignFeatureToFarmer, assignFeaturesBulk,
    prepareFarmerImport, saveFarmerImport,
    resetForClientSwitch,
  }
})
