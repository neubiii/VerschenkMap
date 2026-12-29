import { createRouter, createWebHistory, START_LOCATION, type RouteComponent } from 'vue-router'
import { useAuthStore } from '@/features/auth/authStore'
import ExploreView from '@/features/discovery/ExploreView.vue'

class PageLoadError extends Error {}

function page(load: () => Promise<{ default: RouteComponent }>) {
  return () =>
    load().catch((cause: unknown) => {
      throw new PageLoadError('The page’s code couldn’t be loaded.', { cause })
    })
}

const AuthView = page(() => import('@/features/auth/AuthView.vue'))

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'explore', component: ExploreView },
    {
      path: '/post',
      name: 'post',
      component: page(() => import('@/features/posting/PostingView.vue')),
    },
    {
      path: '/saved',
      name: 'saved',
      component: page(() => import('@/features/discovery/SavedView.vue')),
      meta: { requiresAuth: true },
    },
    {
      path: '/profile',
      name: 'profile',
      component: page(() => import('@/features/auth/ProfileView.vue')),
      meta: { requiresAuth: true },
    },
    {
      path: '/profile/postings/:postingId/edit',
      name: 'edit-posting',
      component: page(() => import('@/features/posting/EditPostingView.vue')),
      props: true,
      meta: { requiresAuth: true },
    },
    { path: '/sign-in', name: 'sign-in', component: AuthView, props: { mode: 'sign-in' } },
    { path: '/sign-up', name: 'sign-up', component: AuthView, props: { mode: 'sign-up' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

// Only chooses the page a visitor sees; Row Level Security protects the data.
router.beforeEach(async (to) => {
  if (!to.meta.requiresAuth) return
  const auth = useAuthStore()
  await auth.sessionRestored
  if (auth.currentUser) return
  // Without the hash, which may hold an email confirmation link's tokens.
  const redirect = router.resolve({ path: to.path, query: to.query }).fullPath
  return { name: 'sign-in', query: { redirect } }
})

// Only a full load gets a newer deployment's files, but it discards an unpublished draft.
router.onError((error, to, from) => {
  if (!(error instanceof PageLoadError)) {
    console.error(error)
    return
  }
  const isFirstPage = from === START_LOCATION
  const consequence = isFirstPage
    ? 'Otherwise, Explore opens instead.'
    : 'A posting you haven’t published yet would be lost.'
  const reload = window.confirm(
    `This page couldn’t be loaded. Check your connection. Reload to try again? ${consequence}`,
  )
  if (reload) window.location.assign(router.resolve(to.fullPath).href)
  else if (isFirstPage) void router.replace({ name: 'explore' })
})
