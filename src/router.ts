import { createRouter, createWebHistory } from 'vue-router'
import AuthView from '@/features/auth/AuthView.vue'
import ProfileView from '@/features/auth/ProfileView.vue'
import { useAuthStore } from '@/features/auth/authStore'
import ExploreView from '@/features/discovery/ExploreView.vue'
import SavedView from '@/features/discovery/SavedView.vue'
import EditPostingView from '@/features/posting/EditPostingView.vue'
import PostingView from '@/features/posting/PostingView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'explore', component: ExploreView },
    { path: '/post', name: 'post', component: PostingView },
    { path: '/saved', name: 'saved', component: SavedView, meta: { requiresAuth: true } },
    { path: '/profile', name: 'profile', component: ProfileView, meta: { requiresAuth: true } },
    {
      path: '/profile/postings/:postingId/edit',
      name: 'edit-posting',
      component: EditPostingView,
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
