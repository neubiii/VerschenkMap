<script setup lang="ts">
import { inject, ref } from 'vue'
import { LogOutIcon } from '@lucide/vue'
import { authErrorMessage, confirmLogOutKey, signOut } from './auth'

const confirmLogOut = inject(confirmLogOutKey, () => true)
const loggingOut = ref(false)
const error = ref('')

async function logOut() {
  if (loggingOut.value || !confirmLogOut()) return
  loggingOut.value = true
  error.value = ''
  try {
    await signOut()
  } catch (cause) {
    error.value = authErrorMessage(cause)
  } finally {
    loggingOut.value = false
  }
}
</script>

<template>
  <div class="log-out">
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <!-- aria-disabled rather than disabled, so the button keeps focus while the request runs. -->
    <button
      class="button button-tertiary"
      type="button"
      :aria-disabled="loggingOut"
      @click="logOut"
    >
      <LogOutIcon :size="20" aria-hidden="true" />
      {{ loggingOut ? 'Logging out…' : 'Log out' }}
    </button>
  </div>
</template>
