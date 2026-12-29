<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute } from 'vue-router'
import { BookmarkIcon, MapIcon, SquarePlusIcon, UserRoundIcon } from '@lucide/vue'
import { answeredChanges } from '@/accountChanges'
import { useAuthStore } from '@/features/auth/authStore'
import LogOutButton from '@/features/auth/LogOutButton.vue'
import { unseenSaveAccount } from '@/features/discovery/unseenSave'
import {
  pendingReportCount,
  pendingReportsText,
  refreshPendingReports,
} from '@/features/posting/pendingReports'

const { currentUser } = storeToRefs(useAuthStore())
const route = useRoute()

// Editing a posting belongs to Profile, but isn't the page its link opens.
const profileCurrent = computed(() => {
  if (route.name === 'profile') return 'page'
  return route.name === 'edit-posting' ? 'true' : undefined
})

const reportCount = computed(() => pendingReportCount(currentUser.value?.id))

// Every view has its own sidebar, so this also runs on each navigation. Profile loads the postings
// themselves and sets the count from them, so the badge and its list agree.
function refreshReports() {
  if (route.name !== 'profile') void refreshPendingReports(currentUser.value?.id)
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') refreshReports()
}

watch(
  [
    () => currentUser.value?.id,
    () => answeredChanges(currentUser.value?.id, 'postings', 'reports'),
  ],
  refreshReports,
  { immediate: true },
)
onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibilityChange))
</script>

<template>
  <div class="sidebar">
    <p class="brand">VerschenkMap</p>

    <nav aria-label="Main">
      <ul class="nav-list">
        <li>
          <RouterLink class="nav-item" :to="{ name: 'explore' }">
            <MapIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">Explore</span>
          </RouterLink>
        </li>
        <li>
          <RouterLink class="nav-item" :to="{ name: 'post' }">
            <SquarePlusIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">Post</span>
          </RouterLink>
        </li>
        <li v-if="currentUser">
          <RouterLink class="nav-item" :to="{ name: 'saved' }">
            <BookmarkIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">
              Saved items
              <template v-if="unseenSaveAccount === currentUser.id">
                <span class="nav-dot" aria-hidden="true"></span>
                <span class="visually-hidden">(new)</span>
              </template>
            </span>
          </RouterLink>
        </li>
        <li>
          <RouterLink class="nav-item" :to="{ name: 'profile' }" :aria-current="profileCurrent">
            <UserRoundIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">
              Profile
              <template v-if="reportCount">
                <span class="badge" aria-hidden="true">{{ reportCount }}</span>
                <span class="visually-hidden">({{ pendingReportsText(reportCount) }})</span>
              </template>
            </span>
          </RouterLink>
        </li>
      </ul>
    </nav>

    <LogOutButton v-if="currentUser" class="log-out" />
  </div>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.5rem 0.5rem calc(0.5rem + env(safe-area-inset-bottom))
    calc(0.5rem + env(safe-area-inset-left));
  overflow-y: auto;
  color: var(--color-black);
  background: var(--color-surface);
  border-right: 1px solid var(--color-line);
}

/* As tall as the search beside it. */
.brand {
  margin: 0;
  padding-inline: 0.75rem;
  font-size: 1.25rem;
  font-weight: 800;
  line-height: var(--control-size);
  letter-spacing: -0.03em;
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.log-out {
  margin-top: auto;
}

/* Lined up with the navigation's icons and text. */
.log-out :deep(.button) {
  gap: 0.75rem;
  justify-content: flex-start;
  width: 100%;
  padding-inline: 0.75rem;
  font-size: 1rem;
  font-weight: 400;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: var(--control-size);
  padding: 0.375rem 0.75rem;
  color: inherit;
  text-decoration: none;
  border-radius: var(--radius-control);
  transition:
    background-color var(--transition),
    scale var(--transition);
}

@media (hover: hover) {
  .nav-item:not([aria-current]):hover {
    background: var(--color-accent-soft);
    scale: var(--hover-scale);
  }
}

.nav-item:active {
  scale: var(--press-scale);
}

/* RouterLink sets aria-current on the link to the current view. */
.nav-item[aria-current] {
  font-weight: 600;
  background: var(--color-accent-light);
}

.nav-icon {
  flex-shrink: 0;
}

.nav-dot {
  display: inline-block;
  width: 0.5rem;
  height: 0.5rem;
  margin-left: 0.25rem;
  vertical-align: middle;
  background: var(--color-black);
  border-radius: 50%;
}

@media (width < 48rem) {
  .sidebar {
    padding: 0.25rem max(0.5rem, env(safe-area-inset-right))
      calc(0.25rem + env(safe-area-inset-bottom)) max(0.5rem, env(safe-area-inset-left));
    overflow: visible;
    border-top: 1px solid var(--color-line);
    border-right: 0;
  }

  /* Logging out is on Profile instead. */
  .brand,
  .log-out {
    display: none;
  }

  .nav-list {
    flex-direction: row;
  }

  .nav-list > li {
    flex: 1;
  }

  .nav-item {
    flex-direction: column;
    justify-content: center;
    gap: 0.125rem;
    min-height: 3.5rem;
    padding: 0.375rem 0;
    font-size: 0.8125rem;
    text-align: center;
  }
}
</style>
