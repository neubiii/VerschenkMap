import { createRouter, createWebHistory } from 'vue-router'
import ExploreView from '@/features/discovery/ExploreView.vue'
import PostingView from '@/features/posting/PostingView.vue'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'explore', component: ExploreView },
    { path: '/post', name: 'post', component: PostingView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
