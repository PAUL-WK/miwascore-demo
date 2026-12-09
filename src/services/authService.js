import { accountsApi, handleApiError } from './api.js'

function transformAuthResponse(data) {
  return {
    user: {
      id: data.user.id,
      email: data.user.email,
      firstName: data.user.firstName,
      lastName: data.user.lastName,
      phone: data.user.phoneNumber,
      role: data.user.roleName || 'USER',
      userType: data.user.userType || 'USER',
      clients: data.user.clients || data.availableClients,
      organizationId: data.user.organizationId || data.user.organization?.id,
      organizationName: data.user.organizationName || data.user.organization?.name,
      createdAt: data.user.dateCreated,
    },
    tokens: {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      expiresIn: data.expiresIn,
    },
    currentClient: data.currentClient,
    availableClients: data.availableClients,
  }
}

export const authService = {
  async login(credentials) {
    try {
      const response = await accountsApi.post('/v1/auth', credentials)
      return transformAuthResponse(response.data.data)
    } catch (error) {
      throw new Error(handleApiError(error))
    }
  },

  async switchClient(clientId) {
    try {
      const response = await accountsApi.post(`/v1/auth/switch-client?clientId=${encodeURIComponent(clientId)}`)
      return transformAuthResponse(response.data.data)
    } catch (error) {
      throw new Error(handleApiError(error))
    }
  },

  async refreshToken(refreshToken) {
    try {
      const response = await accountsApi.post(`/v1/auth/refresh?refreshToken=${encodeURIComponent(refreshToken)}`)
      return transformAuthResponse(response.data.data)
    } catch (error) {
      throw new Error(handleApiError(error))
    }
  },

  async forgotPassword(email) {
    try {
      const response = await accountsApi.post(`/v1/auth/password/forgot?email=${encodeURIComponent(email)}`)
      return response.data
    } catch (error) {
      throw new Error(handleApiError(error))
    }
  },

  async resetPassword(token, newPassword) {
    try {
      const response = await accountsApi.post(
        `/v1/auth/password/reset?token=${encodeURIComponent(token)}&newPassword=${encodeURIComponent(newPassword)}`
      )
      return response.data
    } catch (error) {
      throw new Error(handleApiError(error))
    }
  },
}
