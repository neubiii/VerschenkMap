<script setup lang="ts">
import { ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { UserRoundIcon } from '@lucide/vue'
import { useAuthStore } from './authStore'
import { fetchDisplayName } from './profile'

const auth = useAuthStore()
const { currentUser } = storeToRefs(auth)

const sessionKnown = ref(false)
void auth.sessionRestored.then(() => (sessionKnown.value = true))

// Empty while the name loads, so the email isn't shown and then replaced.
const accountName = ref('')

watch(
  () => currentUser.value?.id,
  async (userId) => {
    accountName.value = ''
    if (!userId) return
    const displayName = await fetchDisplayName(userId).catch(() => null)
    if (currentUser.value?.id === userId) {
      accountName.value = displayName ?? currentUser.value.email ?? ''
    }
  },
  { immediate: true },
)
</script>

<template>
  <RouterLink v-if="currentUser" class="account-link" :to="{ name: 'profile' }">
    <span class="visually-hidden">Your profile</span>
    <span v-if="accountName" class="account-name">{{ accountName }}</span>
    <span class="account-icon">
      <UserRoundIcon :size="20" aria-hidden="true" />
    </span>
  </RouterLink>
  <RouterLink
    v-else-if="sessionKnown"
    class="button button-primary"
    :to="{ name: 'sign-in', query: { redirect: $route.fullPath } }"
  >
    Sign in
  </RouterLink>
</template>

<style scoped>
.account-link {
  display: flex;
  gap: 0.625rem;
  align-items: center;
  min-width: 0;
  min-height: var(--control-size);
  color: inherit;
  text-decoration: none;
  border-radius: var(--radius-control);
  transition: scale var(--transition);
}

.account-link:active {
  scale: var(--press-scale);
}

.account-name {
  max-width: 16rem;
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (hover: hover) {
  .account-link:hover {
    scale: var(--hover-scale);
  }

  .account-link:hover .account-icon {
    color: var(--color-surface);
    background: var(--color-black);
  }
}

.account-icon {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: var(--control-size);
  height: var(--control-size);
  background: var(--color-surface);
  border-radius: 50%;
  transition:
    color var(--transition),
    background-color var(--transition);
}
</style>
