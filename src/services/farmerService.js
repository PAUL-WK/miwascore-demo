import { dbApi, gisApi, creditApi, handleApiError } from './api'

function transformFarmer(f) {
  return {
    id: f.id,
    farmerCode: f.farmerCode,
    fullName: f.fullName || `${f.firstName || ''} ${f.lastName || ''}`.trim(),
    firstName: f.firstName,
    middleName: f.middleName,
    lastName: f.lastName,
    nationalId: f.nationalId,
    kraPin: f.kraPin,
    phoneNumber: f.phoneNumber,
    altPhoneNumber: f.altPhoneNumber,
    email: f.email,
    gender: f.gender,
    dateOfBirth: f.dateOfBirth,
    county: f.county,
    subCounty: f.subCounty,
    ward: f.ward,
    village: f.village,
    bankName: f.bankName,
    accountNumber: f.accountNumber,
    mpesaNumber: f.mpesaNumber,
    isActive: f.isActive,
    featureCount: f.featureCount ?? 0,
    totalHarvests: f.totalHarvests ?? 0,
    totalYieldTonnes: f.totalYieldTonnes,
    dateCreated: f.dateCreated,
  }
}

function transformParcel(p) {
  return {
    id: p.id,
    parcelCode: p.parcelCode,
    parcelName: p.parcelName,
    localName: p.localName,
    farmerId: p.farmerId,
    farmerCode: p.farmerCode,
    farmerName: p.farmerName,
    farmerPhone: p.farmerPhone,
    boundaryGeojson: p.boundaryGeojson,
    centroidGeojson: p.centroidGeojson,
    areaHectares: p.areaHectares,
    county: p.county,
    subCounty: p.subCounty,
    ward: p.ward,
    varietyName: p.varietyName,
    varietyCode: p.varietyCode,
    maturityMonths: p.maturityMonths,
    tillageMethodName: p.tillageMethodName,
    irrigationTypeName: p.irrigationTypeName,
    plantingDate: p.plantingDate,
    expectedHarvestDate: p.expectedHarvestDate,
    ratoonCycleNumber: p.ratoonCycleNumber,
    lastHarvestDate: p.lastHarvestDate,
    lastHarvestYieldTonnes: p.lastHarvestYieldTonnes,
    soilType: p.soilType,
    landTenureType: p.landTenureType,
    isActive: p.isActive,
    dateCreated: p.dateCreated,
  }
}

export const farmerService = {
  async listFarmers({ page = 0, size = 20 } = {}) {
    try {
      const res = await dbApi.get('/v1/farmers', { params: { page, size } })
      const data = res.data.data
      return {
        content: (data.content || []).map(transformFarmer),
        totalElements: data.totalElements ?? 0,
        totalPages: data.totalPages ?? 1,
      }
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async searchFarmers(query, { page = 0, size = 20 } = {}) {
    try {
      const res = await dbApi.get('/v1/farmers/search', { params: { query, page, size } })
      const data = res.data.data
      return {
        content: (data.content || []).map(transformFarmer),
        totalElements: data.totalElements ?? 0,
        totalPages: data.totalPages ?? 1,
      }
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getFarmer(id) {
    try {
      const res = await dbApi.get(`/v1/farmers/${id}`)
      return transformFarmer(res.data.data)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async createFarmer(clientId, payload) {
    try {
      const res = await dbApi.post(`/v1/farmers/${clientId}`, payload)
      return transformFarmer(res.data.data)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getFarmerParcels(farmerId) {
    try {
      const res = await dbApi.get(`/v1/farmers/${farmerId}/parcels`)
      return (res.data.data || []).map(transformParcel)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async createParcel(clientId, payload) {
    try {
      const res = await dbApi.post(`/v1/parcels/${clientId}`, payload)
      return transformParcel(res.data.data)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getParcelLatestScore(parcelId) {
    try {
      const res = await creditApi.get(`/api/v1/credit/parcels/${parcelId}/history`, { params: { limit: 1 } })
      const rows = res.data.data || []
      if (!rows.length) return null
      const d = rows[0]
      return {
        id: d.id,
        parcelId: d.parcel_id,
        cropHealthScore: d.crop_health_score,
        farmRiskScore: d.farm_risk_score,
        farmerReliabilityScore: d.farmer_reliability_score,
        compositeScore: d.composite_score,
        predictedYieldTotal: d.predicted_yield_tonnes_total,
        predictedRevenueKes: d.predicted_revenue_kes,
        loanCeilingKes: d.loan_ceiling_kes,
        growthStageMonth: d.growth_stage_month,
        expectedHarvestDate: d.expected_harvest_date,
        scoreValidUntil: d.score_valid_until,
        dateCreated: d.date_created,
      }
    } catch {
      return null
    }
  },

  async submitLoanApplication(payload) {
    try {
      const res = await creditApi.post('/api/v1/loans/', payload)
      return res.data.data
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  // ── GIS layer management ────────────────────────────────────────────────

  async listClientLayers(clientId) {
    try {
      const res = await gisApi.get('/api/v1/layers', { params: { client: clientId } })
      const data = res.data.data
      return data?.content || data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async createLayer(payload) {
    try {
      const res = await gisApi.post('/api/v1/layers', payload)
      return res.data.data
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async deleteLayer(layerId) {
    try {
      await gisApi.delete(`/api/v1/layers/${layerId}`)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  // ── GIS layer data (full attributes, server-side paging + CQL filter) ───

  async getLayerData(layerId, { page = 0, size = 50, cqlFilter = null } = {}) {
    try {
      const params = { page, size }
      if (cqlFilter) params.cqlFilter = cqlFilter
      const res = await gisApi.get(`/api/v1/data/${layerId}`, { params })
      const raw = res.data
      if (raw?.type === 'FeatureCollection') return raw
      if (typeof raw === 'string') return JSON.parse(raw)
      return { type: 'FeatureCollection', features: [] }
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getLayerDataCount(layerId, cqlFilter = null) {
    try {
      const params = {}
      if (cqlFilter) params.cqlFilter = cqlFilter
      const res = await gisApi.get(`/api/v1/data/count/${layerId}`, { params })
      return res.data?.data ?? 0
    } catch {
      return 0
    }
  },

  // ── GIS feature lookup (lightweight, used for farmer assignments) ────────

  async getFeatures(layerId) {
    try {
      const res = await dbApi.get('/v1/features', { params: { layer: layerId } })
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async syncFeatures(layerId) {
    try {
      const res = await dbApi.post('/v1/features/sync', null, { params: { layer: layerId } })
      return res.data.data || {}
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getFeatureFarmers(featureId) {
    try {
      const res = await dbApi.get(`/v1/features/${encodeURIComponent(featureId)}/farmers`)
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  // ── Farmer ↔ feature assignments ───────────────────────────────────────

  async assignFeature(farmerId, payload) {
    try {
      const res = await dbApi.post(`/v1/farmers/${farmerId}/features`, payload)
      return res.data.data
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async assignFeaturesBulk(farmerId, assignments) {
    try {
      const res = await dbApi.post(`/v1/farmers/${farmerId}/features/bulk`, assignments)
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getFarmerAssignments(farmerId) {
    try {
      const res = await dbApi.get(`/v1/farmers/${farmerId}/features`)
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async unassignFeature(farmerId, featureId) {
    try {
      await dbApi.delete(`/v1/farmers/${farmerId}/features/${encodeURIComponent(featureId)}`)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  // ── Farmer bulk import ──────────────────────────────────────────────────

  async prepareFarmerImport(file) {
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await dbApi.post('/v1/farmers/imports/prepare', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      return res.data.data
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async saveFarmerImport(clientId, items) {
    try {
      const res = await dbApi.post(`/v1/farmers/imports/save/${clientId}`, items)
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  // ── Layer file upload (GIS service) ────────────────────────────────────

  async uploadLayerFile(layerId, file, mode = 'append') {
    try {
      const fd = new FormData()
      fd.append('layer', layerId)
      fd.append('file', file)
      fd.append('mode', mode)
      const res = await gisApi.post('/api/v1/data/import', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
      })
      return res.data.data
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  // ── Parcel list (legacy parcels, used for credit scoring context) ───────

  async listParcels({ page = 0, size = 20, search = '' } = {}) {
    try {
      const params = { page, size }
      const res = search
        ? await dbApi.get('/v1/parcels/search', { params: { ...params, query: search } })
        : await dbApi.get('/v1/parcels', { params })
      const data = res.data.data
      return {
        content: (data.content || []).map(transformParcel),
        totalElements: data.totalElements ?? 0,
        totalPages: data.totalPages ?? 1,
      }
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getParcel(id) {
    try {
      const res = await dbApi.get(`/v1/parcels/${id}`)
      return transformParcel(res.data.data)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },
}
