import { createRouter, createWebHistory, createWebHashHistory } from 'vue-router'
import { DEMO_MODE } from '@/demo/mockServer.js'
import { useAuthStore } from '@/stores/authStore.js'

const router = createRouter({
  // Hash URLs in demo mode so the static build works on any host without rewrites
  history: DEMO_MODE ? createWebHashHistory() : createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/login',           component: () => import('@/views/auth/LoginView.vue'),          meta: { public: true } },
    { path: '/forgot-password', component: () => import('@/views/auth/ForgotPasswordView.vue'), meta: { public: true } },
    { path: '/reset-password',  component: () => import('@/views/auth/ResetPasswordView.vue'),  meta: { public: true } },
    { path: '/select-client',   component: () => import('@/views/auth/ClientSelectionView.vue'), meta: { public: false } },
    {
      path: '/dashboard',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/CreditPortfolioView.vue') }],
    },
    {
      path: '/farmers',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/FarmersView.vue') }],
    },
    {
      path: '/farmer-:farmerId',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', name: 'farmer-detail', component: () => import('@/views/FarmerDetailView.vue'), props: true }],
    },
    {
      path: '/pipeline',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/LoanPipelineView.vue') }],
    },
    {
      path: '/loan-:loanId',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', name: 'loan-detail', component: () => import('@/views/LoanDetailView.vue'), props: true }],
    },
    {
      path: '/layers',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/LayersView.vue') }],
    },
    {
      path: '/parcels',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/ParcelsView.vue') }],
    },
    {
      path: '/parcel-:parcelId',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', name: 'parcel-detail', component: () => import('@/views/ParcelDetailView.vue'), props: true }],
    },
    {
      path: '/verify',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/VerificationListView.vue') }],
    },
    {
      path: '/field-check',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/NewFieldCheckView.vue') }],
    },
    {
      path: '/verify-:parcelId',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', name: 'field-verification', component: () => import('@/views/VerificationView.vue'), props: true }],
    },
    {
      path: '/alerts',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/CreditAlertsView.vue') }],
    },
    {
      path: '/maps',
      component: () => import('@/components/layouts/AppLayout.vue'),
      meta: { fullScreen: true },
      children: [{ path: '', component: () => import('@/views/CreditRiskMapsView.vue') }],
    },
    {
      path: '/satellite',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/SatelliteIndicesView.vue') }],
    },
    {
      path: '/satellite-run-:runId',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', name: 'satellite-run', component: () => import('@/views/SatelliteRunView.vue'), props: true }],
    },
    {
      path: '/register',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/FarmerRegisterView.vue') }],
    },
    {
      path: '/register-farmer-:farmerId',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', name: 'register-farmer', component: () => import('@/views/FarmerRecordView.vue'), props: true }],
    },
    {
      path: '/register-loans',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', component: () => import('@/views/LoanRegisterView.vue') }],
    },
    {
      path: '/register-loan-:loanId',
      component: () => import('@/components/layouts/AppLayout.vue'),
      children: [{ path: '', name: 'register-loan', component: () => import('@/views/LoanRecordView.vue'), props: true }],
    },
    { path: '/', redirect: '/dashboard' },
    { path: '/:pathMatch(.*)*', component: () => import('@/views/NotFoundView.vue') },
  ],
})

router.beforeEach((to) => {
  const authStore = useAuthStore()

  if (to.meta.public) {
    if (authStore.isAuthenticated && to.path === '/login') {
      const clients = authStore.availableClients || []
      const isAdmin = authStore.user?.userType === 'ADMIN'
      return isAdmin || clients.length > 1 ? { path: '/select-client' } : { path: '/dashboard' }
    }
    return true
  }

  if (!authStore.isAuthenticated) {
    return to.path === '/'
      ? { path: '/login' }
      : { path: '/login', query: { redirect: to.fullPath } }
  }

  if (to.path === '/select-client' && authStore.isAuthenticated) return true

  return true
})

export default router
