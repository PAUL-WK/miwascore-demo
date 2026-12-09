import axios from 'axios'
import router from '@/router/index.js'
import { DEMO_MODE, createDemoAdapter } from '@/demo/mockServer.js'

const API_URLS = {
  accounts: import.meta.env.VITE_ACCOUNTS_API_URL || 'http://localhost:8081',
  db:       import.meta.env.VITE_DB_API_URL        || 'http://localhost:8083',
  credit:   import.meta.env.VITE_CREDIT_API_URL    || 'http://localhost:8089',
  gis:      import.meta.env.VITE_GIS_API_URL       || 'http://localhost:8082',
}

let _tokenCache = { accessToken: null, clientId: null }

export const updateTokenCache = (accessToken, clientId) => {
  _tokenCache = { accessToken: accessToken || null, clientId: clientId || null }
}

export const clearTokenCache = () => {
  _tokenCache = { accessToken: null, clientId: null }
}

const getAuthData = () => {
  try {
    const stored = localStorage.getItem('agrisense-finance-auth')
    return stored ? JSON.parse(stored) : null
  } catch {
    return null
  }
}

const getAccessToken = () =>
  _tokenCache.accessToken || getAuthData()?.tokens?.accessToken || null

const getCurrentClientId = () =>
  _tokenCache.clientId || getAuthData()?.currentClient?.id || null

const createApiInstance = (baseURL, options = {}) => {
  const instance = axios.create({
    baseURL,
    timeout: 30000,
    headers: { 'Content-Type': 'application/json' },
    // Demo mode: answer every call in the browser from sample data (no backend needed)
    ...(DEMO_MODE ? { adapter: createDemoAdapter(options.service) } : {}),
  })

  instance.interceptors.request.use(
    (config) => {
      const token = getAccessToken()
      if (token) config.headers.Authorization = `Bearer ${token}`
      const clientId = getCurrentClientId()
      if (clientId) {
        config.headers['X-Client-ID'] = clientId
        if (options.appendClientParam) {
          config.params = { client: clientId, ...(config.params || {}) }
        }
      }
      return config
    },
    (error) => Promise.reject(error)
  )

  instance.interceptors.response.use(
    (response) => response,
    (error) => {
      const url = error.config?.url || ''
      const isAuthEndpoint = url.includes('/v1/auth') && !url.includes('switch-client')
      if (error.response?.status === 401 && !isAuthEndpoint) {
        try { localStorage.removeItem('agrisense-finance-auth') } catch {}
        router.push('/login')
      }
      return Promise.reject(error)
    }
  )

  return instance
}

export const accountsApi = createApiInstance(API_URLS.accounts, { appendClientParam: true, service: 'accounts' })
export const dbApi       = createApiInstance(API_URLS.db, { appendClientParam: true, service: 'db' })
export const creditApi   = createApiInstance(API_URLS.credit, { service: 'credit' })
export const gisApi      = createApiInstance(API_URLS.gis, { service: 'gis' })

export const handleApiError = (error) => {
  if (axios.isAxiosError(error)) {
    const message =
      error.response?.data?.status?.description ||
      error.response?.data?.message ||
      error.response?.data?.error
    if (message) return message
    switch (error.response?.status) {
      case 400: return 'Invalid request. Please check your input.'
      case 401: return 'Session expired. Please login again.'
      case 403: return 'You do not have permission to perform this action.'
      case 404: return 'The requested resource was not found.'
      case 500: return 'Server error. Please try again later.'
      default:  return error.message || 'An unexpected error occurred.'
    }
  }
  return 'An unexpected error occurred.'
}
