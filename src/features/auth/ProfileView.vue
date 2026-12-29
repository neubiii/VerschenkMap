<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import TabList from '@/components/TabList.vue'
import CollectedItems from '@/features/discovery/CollectedItems.vue'
import type { CollectedItemsState } from '@/features/discovery/collectedItems'
import MyPostings from '@/features/posting/MyPostings.vue'
import type { OwnPostingsState } from '@/features/posting/ownPostings'
import { pendingReportCount, pendingReportsText } from '@/features/posting/pendingReports'
import { useAuthStore } from './authStore'
import ProfileOverview from './ProfileOverview.vue'

type ProfileTab = 'information' | 'posted' | 'taken'

const TABS: { id: ProfileTab; label: string }[] = [
  { id: 'information', label: 'Profile information' },
  { id: 'posted', label: 'Posted items' },
  { id: 'taken', label: 'Taken items' },
]

const route = useRoute()
const router = useRouter()
const { currentUser } = storeToRefs(useAuthStore())

// In the URL, so other pages can link to a tab and reloading keeps it.
const tab = computed<ProfileTab>({
  get: () => TABS.find(({ id }) => id === route.query.tab)?.id ?? 'information',
  set: (id) => {
    void router.replace({ query: id === 'information' ? {} : { tab: id } })
  },
})

const tabs = computed(() => {
  const count = pendingReportCount(currentUser.value?.id)
  if (!count) return TABS
  const badge = { count, description: pendingReportsText(count) }
  return TABS.map((entry) => (entry.id === 'posted' ? { ...entry, badge } : entry))
})

const postingsState = shallowRef<OwnPostingsState>({ status: 'loading' })
const ownPostings = computed(() => {
  const state = postingsState.value
  return state.status === 'loaded' && state.userId === currentUser.value?.id ? state : undefined
})

const collectedState = shallowRef<CollectedItemsState>({ status: 'loading' })
const collectedCount = computed(() => {
  const state = collectedState.value
  return state.status === 'loaded' && state.userId === currentUser.value?.id
    ? state.total
    : undefined
})

// Covers signing out here or in another tab, and a session that can no longer be refreshed.
watch(currentUser, (user) => {
  if (!user) router.replace({ name: 'sign-in', query: { redirect: route.path } })
})
</script>

<template>
  <DashboardLayout>
    <header class="page-header">
      <div class="page-heading">
        <h1 class="page-title">Profile</h1>
      </div>
      <div v-if="currentUser" class="page-bar">
        <TabList v-model="tab" :tabs="tabs" label="Profile" name="profile" />
      </div>
    </header>

    <div v-if="currentUser" class="page page-wide">
      <div id="profile-panel" role="tabpanel" :aria-labelledby="`profile-tab-${tab}`">
        <ProfileOverview
          v-if="tab === 'information'"
          class="appear"
          :postings="ownPostings?.postings"
          :posting-total="ownPostings?.total"
          :postings-failed="postingsState.status === 'failed'"
          :collected-count="collectedCount"
          :collected-failed="collectedState.status === 'failed'"
        />
        <!-- Stays mounted, so an open question or a change being saved survives switching tabs. -->
        <MyPostings v-show="tab === 'posted'" @state="postingsState = $event" />
        <CollectedItems v-show="tab === 'taken'" @state="collectedState = $event" />
      </div>
    </div>
  </DashboardLayout>
</template>
