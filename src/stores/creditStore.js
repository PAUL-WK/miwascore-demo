import { defineStore } from 'pinia'
import { ref } from 'vue'
import { creditService } from '@/services/creditService'

export const useCreditStore = defineStore('credit', () => {
  // ── State ──────────────────────────────────────────────────────────────────
  const selectedLoan = ref(null)
  const loanAlerts   = ref([])
  const portfolio    = ref([])
  const portfolioSummary = ref(null)
  const openAlerts   = ref([])

  // Risk maps
  const riskMapData  = ref([])
  const alertMapData = ref([])
  const deltaMapData = ref([])

  // UI state
  const isLoading = ref(false)
  const isSaving  = ref(false)
  const error     = ref(null)

  // ── Actions ────────────────────────────────────────────────────────────────

  async function fetchPortfolio(status = null, { page = 0, size = 10 } = {}) {
    isLoading.value = true
    error.value = null
    try {
      portfolio.value = await creditService.getPortfolio(status, page * size, size)
    } catch (err) {
      error.value = err.message
    } finally {
      isLoading.value = false
    }
  }

  async function fetchPortfolioSummary() {
    try {
      portfolioSummary.value = await creditService.getPortfolioSummary()
    } catch {
      portfolioSummary.value = null
    }
  }

  async function fetchOpenAlerts() {
    isLoading.value = true
    error.value = null
    try {
      openAlerts.value = await creditService.getOpenAlerts()
    } catch (err) {
      error.value = err.message
    } finally {
      isLoading.value = false
    }
  }

  async function fetchLoanDetail(loanId) {
    isLoading.value = true
    error.value = null
    try {
      selectedLoan.value = await creditService.getLoanDetail(loanId)
      loanAlerts.value   = await creditService.getLoanAlerts(loanId)
    } catch (err) {
      error.value = err.message
    } finally {
      isLoading.value = false
    }
  }

  async function approveLoan(loanId, payload) {
    isSaving.value = true
    error.value = null
    try {
      const updated = await creditService.approveLoan(loanId, payload)
      _replaceLoanInPortfolio(updated)
      return updated
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  async function rejectLoan(loanId, reason) {
    isSaving.value = true
    error.value = null
    try {
      const updated = await creditService.rejectLoan(loanId, reason)
      _replaceLoanInPortfolio(updated)
      return updated
    } catch (err) {
      error.value = err.message
      throw err
    } finally {
      isSaving.value = false
    }
  }

  async function fetchRiskMapData() {
    try { riskMapData.value = await creditService.getRiskMapData() } catch { riskMapData.value = [] }
  }

  async function fetchAlertMapData() {
    try { alertMapData.value = await creditService.getAlertMapData() } catch { alertMapData.value = [] }
  }

  async function fetchDeltaMapData() {
    try { deltaMapData.value = await creditService.getDeltaMapData() } catch { deltaMapData.value = [] }
  }

  function _replaceLoanInPortfolio(updated) {
    const idx = portfolio.value.findIndex(l => l.id === updated.id)
    if (idx !== -1) portfolio.value[idx] = updated
    if (selectedLoan.value?.id === updated.id) selectedLoan.value = updated
  }

  return {
    selectedLoan, loanAlerts,
    portfolio, portfolioSummary, openAlerts,
    riskMapData, alertMapData, deltaMapData,
    isLoading, isSaving, error,
    fetchPortfolio, fetchPortfolioSummary, fetchOpenAlerts,
    fetchLoanDetail, approveLoan, rejectLoan,
    fetchRiskMapData, fetchAlertMapData, fetchDeltaMapData,
  }
})
