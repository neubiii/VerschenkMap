<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import TabList from '@/components/TabList.vue'
import MyPostings from '@/features/posting/MyPostings.vue'
import type { OwnPostingsState } from '@/features/posting/ownPostings'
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

const postingsState = shallowRef<OwnPostingsState>({ status: 'loading' })
const ownPostings = computed(() => {
  const state = postingsState.value
  return state.status === 'loaded' && state.userId === currentUser.value?.id
    ? state.postings
    : undefined
})

// Covers signing out here or in another tab, and a session that can no longer be refreshed.
watch(currentUser, (user) => {
  if (!user) router.replace({ name: 'sign-in', query: { redirect: route.path } })
})
</script>

<template>
  <DashboardLayout>
    <div class="page page-wide">
      <h1 class="page-title">Profile</h1>

      <template v-if="currentUser">
        <TabList v-model="tab" :tabs="TABS" label="Profile" name="profile" />

        <div id="profile-panel" role="tabpanel" :aria-labelledby="`profile-tab-${tab}`">
          <ProfileOverview
            v-if="tab === 'information'"
            class="appear"
            :postings="ownPostings"
            :postings-failed="postingsState.status === 'failed'"
          />
          <!-- Stays mounted, so an open form or a change being saved survives switching tabs. -->
          <MyPostings
            v-show="tab !== 'information'"
            :show="tab === 'taken' ? 'taken' : 'posted'"
            @state="postingsState = $event"
          />
        </div>
      </template>
    </div>
  </DashboardLayout>
</template>
