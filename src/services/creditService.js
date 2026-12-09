import { creditApi, handleApiError } from './api'

function transformScore(d) {
  return {
    id: d.id,
    parcelId: d.parcel_id,
    farmerId: d.farmer_id,
    cropHealthScore: d.crop_health_score,
    farmRiskScore: d.farm_risk_score,
    farmerReliabilityScore: d.farmer_reliability_score,
    compositeScore: d.composite_score,
    predictedYieldTotal: d.predicted_yield_tonnes_total,
    predictedYieldConfidence: d.predicted_yield_confidence,
    predictedRevenueKes: d.predicted_revenue_kes,
    loanCeilingKes: d.loan_ceiling_kes,
    growthStageMonth: d.growth_stage_month,
    expectedHarvestDate: d.expected_harvest_date,
    scoreValidUntil: d.score_valid_until,
    eoJobId: d.eo_job_id,
    dateCreated: d.date_created,
  }
}

function transformLoan(d) {
  return {
    id: d.id,
    farmerId: d.farmer_id,
    parcelId: d.parcel_id,
    bankName: d.bank_name,
    loanProductName: d.loan_product_name,
    requestedAmountKes: d.requested_amount_kes,
    approvedAmountKes: d.approved_amount_kes,
    interestRateAnnual: d.interest_rate_annual,
    loanTenorMonths: d.loan_tenor_months,
    creditScoreAtApplication: d.credit_score_at_application,
    loanCeilingAtApplication: d.loan_ceiling_at_application,
    predictedRevenueAtApplication: d.predicted_revenue_at_application,
    expectedRepaymentDate: d.expected_repayment_date,
    status: d.status,
    submittedAt: d.submitted_at,
    approvedAt: d.approved_at,
    milestones: (d.milestones || []).map(transformMilestone),
    rejectionReason: d.rejection_reason,
    farmerName: d.farmer_name,
    farmerCode: d.farmer_code,
    farmerPhone: d.farmer_phone,
    village: d.village,
    areaHa: d.area_ha,
    cropCycle: d.crop_cycle,
    expectedHarvestDate: d.expected_harvest_date,
    currentScore: d.current_score,
    currentChs: d.current_chs,
    chsChange30d: d.chs_change_30d,
    currentCeilingKes: d.current_ceiling_kes,
    currentCropValueKes: d.current_crop_value_kes,
    disbursedKes: d.disbursed_kes,
    openAlertCount: d.open_alert_count,
    dateCreated: d.date_created,
  }
}

function transformMilestone(m) {
  return {
    id: m.id,
    milestoneName: m.milestone_name,
    growthMonth: m.growth_month,
    plannedAmountKes: m.planned_amount_kes,
    disbursedAmountKes: m.disbursed_amount_kes,
    minChsRequired: m.min_chs_required,
    chsAtCheck: m.chs_at_check,
    status: m.status,
    plannedDate: m.planned_date,
    disbursedAt: m.disbursed_at,
  }
}

function transformAlert(a) {
  return {
    id: a.id,
    loanApplicationId: a.loan_application_id,
    alertType: a.alert_type,
    message: a.message,
    bankNotified: a.bank_notified,
    bankNotifiedAt: a.bank_notified_at,
    resolved: a.resolved,
    parcelId: a.parcel_id,
    farmerName: a.farmer_name,
    exposureKes: a.exposure_kes,
    dateCreated: a.date_created,
  }
}

export const creditService = {
  async getParcelScoreHistory(parcelId, limit = 20) {
    try {
      const res = await creditApi.get(`/api/v1/credit/parcels/${parcelId}/history`, { params: { limit } })
      return (res.data.data || []).map(transformScore)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  // The four-step field verification (verify, track record, size and monitor, recover)
  async getFieldVerification(parcelId) {
    try {
      const res = await creditApi.get(`/api/v1/credit/parcels/${encodeURIComponent(parcelId)}/verification`)
      return res.data.data
    } catch (err) { throw new Error(handleApiError(err)) }
  },
  // Crop health from CVI and NDRE, one reading per satellite pass
  async getFieldHealth(parcelId) {
    try {
      const res = await creditApi.get(`/api/v1/credit/parcels/${encodeURIComponent(parcelId)}/health`)
      return res.data.data
    } catch (err) { throw new Error(handleApiError(err)) }
  },
  // Monthly crop health for every field (map timeline)
  async getMonthlyMapData() {
    try {
      const res = await creditApi.get('/api/v1/bank/maps/monthly')
      return res.data.data
    } catch (err) { throw new Error(handleApiError(err)) }
  },
  // Register a new field from a boundary and the farmer's declaration, ready to verify
  async createFieldCheck(geometry, declaration) {
    try {
      const res = await creditApi.post('/api/v1/credit/field-checks', { geometry, declaration })
      return res.data.data
    } catch (err) { throw new Error(handleApiError(err)) }
  },
  async listVerifications() {
    try {
      const res = await creditApi.get('/api/v1/credit/verifications')
      return res.data.data || []
    } catch (err) { throw new Error(handleApiError(err)) }
  },

  // Past crop cycles per field: satellite-estimated yield vs miller weighbridge deliveries
  async getParcelTrackRecord(parcelId) {
    try {
      const res = await creditApi.get(`/api/v1/credit/parcels/${encodeURIComponent(parcelId)}/track-record`)
      return res.data.data
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  // Latest score in its raw form (includes MiwaScore component breakdown)
  async getParcelScoreRaw(parcelId, limit = 12) {
    try {
      const res = await creditApi.get(`/api/v1/credit/parcels/${encodeURIComponent(parcelId)}/history`, { params: { limit } })
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getLoanDetail(loanId) {
    try {
      const res = await creditApi.get(`/api/v1/loans/${loanId}`)
      return transformLoan(res.data.data)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getLoanAlerts(loanId) {
    try {
      const res = await creditApi.get(`/api/v1/loans/${loanId}/alerts`)
      return (res.data.data || []).map(transformAlert)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async approveLoan(loanId, payload) {
    try {
      const res = await creditApi.post(`/api/v1/loans/${loanId}/approve`, payload)
      return transformLoan(res.data.data)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async rejectLoan(loanId, rejectionReason) {
    try {
      const res = await creditApi.post(`/api/v1/loans/${loanId}/reject`, { rejection_reason: rejectionReason })
      return transformLoan(res.data.data)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getPortfolio(status = null, skip = 0, limit = 50) {
    try {
      const params = { skip, limit }
      if (status) params.status = status
      const res = await creditApi.get('/api/v1/bank/portfolio', { params })
      return (res.data.data || []).map(transformLoan)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getPortfolioSummary() {
    try {
      const res = await creditApi.get('/api/v1/bank/summary')
      return res.data.data
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getOpenAlerts() {
    try {
      const res = await creditApi.get('/api/v1/bank/alerts/open')
      return (res.data.data || []).map(transformAlert)
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getRiskMapData() {
    try {
      const res = await creditApi.get('/api/v1/bank/maps/portfolio-risk')
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getAlertMapData() {
    try {
      const res = await creditApi.get('/api/v1/bank/maps/covenant-alerts')
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },

  async getDeltaMapData() {
    try {
      const res = await creditApi.get('/api/v1/bank/maps/score-delta')
      return res.data.data || []
    } catch (err) {
      throw new Error(handleApiError(err))
    }
  },
}
