import { nextTick } from 'vue'
import { createRouter, createWebHistory, START_LOCATION, type RouteComponent } from 'vue-router'
import { focusPageHeading } from '@/components/layout/focusPageHeading'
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
    title?: string
    requiresAuth?: boolean
  }
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'explore', component: ExploreView, meta: { title: 'Explore free items' } },
    {
      path: '/post',
      name: 'post',
      component: page(() => import('@/features/posting/PostingView.vue')),
      meta: { title: 'Post free items' },
    },
    {
      path: '/saved',
      name: 'saved',
      component: page(() => import('@/features/discovery/SavedView.vue')),
      meta: { title: 'Saved items', requiresAuth: true },
    },
    {
      path: '/profile',
      name: 'profile',
      component: page(() => import('@/features/auth/ProfileView.vue')),
      meta: { title: 'Profile', requiresAuth: true },
    },
    {
      path: '/profile/postings/:postingId/edit',
      name: 'edit-posting',
      component: page(() => import('@/features/posting/EditPostingView.vue')),
      props: true,
      meta: { title: 'Edit posting', requiresAuth: true },
    },
    {
      path: '/sign-in',
      name: 'sign-in',
      component: AuthView,
      props: { mode: 'sign-in' },
      meta: { title: 'Sign in' },
    },
    {
      path: '/sign-up',
      name: 'sign-up',
      component: AuthView,
      props: { mode: 'sign-up' },
      meta: { title: 'Create an account' },
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

// Only chooses the page a visitor sees; Row Level Security protects the data.
router.beforeEach(async (to) => {
  const auth = useAuthStore()
  // An email confirmation link's tokens, which Supabase has read once the session is restored.
  if (to.hash.includes('access_token=')) {
    await auth.sessionRestored
    return { path: to.path, query: to.query, replace: true }
  }
  if (!to.meta.requiresAuth) return
  await auth.sessionRestored
  if (auth.currentUser) return
  const redirect = router.resolve({ path: to.path, query: to.query }).fullPath
  return { name: 'sign-in', query: { redirect } }
})

// The link that was followed disappears with its page, which would leave the focus nowhere.
router.afterEach(async (to, from, failure) => {
  if (failure) return
  document.title = `${to.meta.title} – VerschenkMap`
  if (from === START_LOCATION || to.path === from.path) return
  await nextTick()
  if (document.activeElement === document.body) focusPageHeading(document.querySelector('h1'))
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
