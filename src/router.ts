import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/features/auth/authStore'
import ExploreView from '@/features/discovery/ExploreView.vue'

const AuthView = () => import('@/features/auth/AuthView.vue')

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'explore', component: ExploreView },
    { path: '/post', name: 'post', component: () => import('@/features/posting/PostingView.vue') },
    {
      path: '/saved',
      name: 'saved',
      component: () => import('@/features/discovery/SavedView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/profile',
      name: 'profile',
      component: () => import('@/features/auth/ProfileView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/profile/postings/:postingId/edit',
      name: 'edit-posting',
      component: () => import('@/features/posting/EditPostingView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    { path: '/sign-in', name: 'sign-in', component: AuthView, props: { mode: 'sign-in' } },
    { path: '/sign-up', name: 'sign-up', component: AuthView, props: { mode: 'sign-up' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

// Decides only which page a visitor sees; it protects no data. Access to stored data will be
// enforced by the database's Row Level Security.
router.beforeEach(async (to) => {
  if (!to.meta.requiresAuth) return
  const auth = useAuthStore()
  await auth.sessionRestored
  if (auth.currentUser) return
  // The path and query, not the hash, which may hold tokens from an email confirmation link.
  const redirect = router.resolve({ path: to.path, query: to.query }).fullPath
  return { name: 'sign-in', query: { redirect } }
})

// A page's code can fail to load: offline, or replaced by a newer deployment. Only a full load gets
// the new files, but it discards an unpublished draft, so the visitor decides.
router.onError((_error, to) => {
  const reload = window.confirm(
    'This page couldn’t be loaded. Check your connection. Reload to try again? A posting you haven’t published yet would be lost.',
  )
  if (reload) window.location.assign(router.resolve(to.fullPath).href)
})
