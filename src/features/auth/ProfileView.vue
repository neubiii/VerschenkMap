<script setup lang="ts">
import { ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import { LogOutIcon, UserRoundIcon } from '@lucide/vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import MyPostings from '@/features/posting/MyPostings.vue'
import { authErrorMessage, signOut } from './auth'
import { useAuthStore } from './authStore'

const route = useRoute()
const router = useRouter()
const { currentUser } = storeToRefs(useAuthStore())

const signingOut = ref(false)
const signOutError = ref('')

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })

// Covers signing out here or in another tab, and a session that can no longer be refreshed.
watch(currentUser, (user) => {
  if (!user) router.replace({ name: 'sign-in', query: { redirect: route.path } })
})

async function handleSignOut() {
  if (signingOut.value) return
  signingOut.value = true
  signOutError.value = ''
  try {
    await signOut()
  } catch (error) {
    signOutError.value = authErrorMessage(error)
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <DashboardLayout>
    <div class="page page-wide">
      <h1 class="page-title">Profile</h1>

      <template v-if="currentUser">
        <section class="panel account" aria-labelledby="account-heading">
          <h2 id="account-heading" class="visually-hidden">Account</h2>
          <span class="account-icon"><UserRoundIcon :size="26" aria-hidden="true" /></span>
          <div class="account-text">
            <p class="account-email">{{ currentUser.email }}</p>
            <p class="hint">
              Account created {{ dateFormat.format(new Date(currentUser.created_at)) }}
            </p>
          </div>
          <!-- aria-disabled rather than disabled, so the button keeps focus while the request runs. -->
          <button class="button" type="button" :aria-disabled="signingOut" @click="handleSignOut">
            <LogOutIcon :size="18" aria-hidden="true" />
            {{ signingOut ? 'Signing out…' : 'Sign out' }}
          </button>
          <p v-if="signOutError" class="field-error account-note" role="alert">
            {{ signOutError }}
          </p>
          <p class="hint account-note">
            Your email address is never shown to other people. You choose for each posting whether
            viewers see your name.
          </p>
        </section>

        <MyPostings />
      </template>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.account {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  align-items: center;
  padding: 1.25rem;
  border-radius: var(--radius-container);
}

.account-icon {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 3.5rem;
  height: 3.5rem;
  background: var(--color-accent);
  border-radius: 50%;
}

.account-text {
  flex: 1 1 12rem;
  min-width: 0;
}

.account-email {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.account-note {
  flex-basis: 100%;
  margin: 0;
}
</style>
