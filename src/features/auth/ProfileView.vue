<script setup lang="ts">
import { ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import { LogOutIcon } from '@lucide/vue'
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
    <div class="page">
      <h1 class="page-title">Profile</h1>

      <template v-if="currentUser">
        <section class="panel" aria-labelledby="account-heading">
          <h2 id="account-heading" class="panel-title">Account</h2>
          <dl class="account">
            <div>
              <dt>Email</dt>
              <dd>{{ currentUser.email }}</dd>
            </div>
            <div>
              <dt>Account created</dt>
              <dd>{{ dateFormat.format(new Date(currentUser.created_at)) }}</dd>
            </div>
          </dl>
          <p class="hint">
            Your email address is never shown to other people. Whether viewers see your name is a
            separate choice you make for each posting.
          </p>
        </section>

        <div class="sign-out">
          <!-- aria-disabled rather than disabled, so the button keeps focus while the request runs. -->
          <button class="button" type="button" :aria-disabled="signingOut" @click="handleSignOut">
            <LogOutIcon :size="18" aria-hidden="true" />
            {{ signingOut ? 'Signing out…' : 'Sign out' }}
          </button>
          <p v-if="signOutError" class="field-error" role="alert">{{ signOutError }}</p>
        </div>

        <MyPostings />
      </template>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.account {
  display: grid;
  gap: 0.5rem;
  margin: 0.5rem 0 0.75rem;
}

.account dt {
  font-size: 0.875rem;
  color: var(--color-muted);
}

.account dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.sign-out {
  margin-top: 1rem;
}

.sign-out .button[aria-disabled='true'] {
  cursor: progress;
}
</style>
