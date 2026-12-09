import { defineStore } from 'pinia'
import { authService } from '@/services/authService.js'
import { updateTokenCache, clearTokenCache } from '@/services/api.js'
import router from '@/router/index.js'

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null,
    tokens: null,
    currentClient: null,
    error: null,
    isAuthenticated: false,
    isLoading: false,
    availableClients: [],
  }),

  getters: {
    isAdmin: (state) => state.user?.isAdmin === true || state.user?.userType === 'ADMIN',
  },

  actions: {
    async login(email, password) {
      this.isLoading = true
      this.error = null
      try {
        const response = await authService.login({ email, password })
        const clients = response.availableClients || []
        this.user = response.user
        this.tokens = response.tokens
        this.isAuthenticated = true
        this.currentClient = response.currentClient || clients[0] || null
        this.availableClients = clients
        this.error = null
        updateTokenCache(response.tokens?.accessToken, this.currentClient?.id)
      } catch (err) {
        this.user = null
        this.tokens = null
        this.isAuthenticated = false
        this.currentClient = null
        this.availableClients = []
        this.error = err instanceof Error ? err.message : 'Login failed'
        clearTokenCache()
        throw err
      } finally {
        this.isLoading = false
      }
    },

    logout() {
      this.user = null
      this.tokens = null
      this.isAuthenticated = false
      this.isLoading = false
      this.error = null
      this.currentClient = null
      this.availableClients = []
      clearTokenCache()
      router.push('/login')
    },

    async refreshAuth() {
      if (!this.tokens?.refreshToken) throw new Error('No refresh token available')
      try {
        const response = await authService.refreshToken(this.tokens.refreshToken)
        const clients = response.availableClients || this.availableClients
        this.user = response.user
        this.tokens = response.tokens
        this.isAuthenticated = true
        this.currentClient = response.currentClient || this.currentClient || clients[0] || null
        this.availableClients = clients
        updateTokenCache(response.tokens?.accessToken, this.currentClient?.id)
      } catch (err) {
        this.logout()
        throw err
      }
    },

    async switchClient(clientId) {
      this.isLoading = true
      this.error = null
      try {
        const response = await authService.switchClient(clientId)
        this.user = response.user
        this.tokens = response.tokens
        this.currentClient = response.currentClient || null
        this.availableClients = response.availableClients || this.availableClients
        updateTokenCache(response.tokens?.accessToken, this.currentClient?.id)
      } catch (err) {
        this.error = err instanceof Error ? err.message : 'Failed to switch client'
        throw err
      } finally {
        this.isLoading = false
      }
    },

    clearError() {
      this.error = null
    },
  },

  persist: {
    key: 'agrisense-finance-auth',
    pick: ['user', 'tokens', 'isAuthenticated', 'currentClient', 'availableClients'],
  },
})
