<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { BookmarkIcon, HeartIcon, MailIcon, MapPinIcon } from '@lucide/vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import { supabase } from '@/supabase'
import { authErrorMessage, PASSWORD_MIN_LENGTH, signIn, signUp } from './auth'
import { useAuthStore } from './authStore'

const props = defineProps<{
  mode: 'sign-in' | 'sign-up'
}>()

const BENEFITS = [
  { icon: MapPinIcon, text: 'Put your free items on the map' },
  { icon: BookmarkIcon, text: 'Save postings for later' },
  { icon: HeartIcon, text: 'Report what you collected and say thanks' },
]

const route = useRoute()
const router = useRouter()
const { currentUser } = storeToRefs(useAuthStore())

const email = ref('')
const password = ref('')
// Field errors appear only after trying to submit, not while the user is still typing.
const triedSubmit = ref(false)
const busy = ref(false)
const formError = ref('')
const confirmationSentTo = ref('')
const heading = useTemplateRef<HTMLHeadingElement>('heading')

const isSignUp = computed(() => props.mode === 'sign-up')

// Only paths on this site, so a crafted link such as /sign-in?redirect=https://… can't send someone
// elsewhere after signing in or from the confirmation email. Parsing it as the browser will catches
// forms such as "/\host" or "/<tab>/host", which resolve to another site.
const returnPath = computed<RouteLocationRaw>(() => {
  const redirect = route.query.redirect
  if (typeof redirect !== 'string' || !redirect.startsWith('/')) return { name: 'profile' }
  try {
    const url = new URL(redirect, window.location.origin)
    return url.origin === window.location.origin && !url.pathname.startsWith('//')
      ? url.pathname + url.search + url.hash
      : { name: 'profile' }
  } catch {
    return { name: 'profile' }
  }
})

const emailError = computed(() => {
  if (!triedSubmit.value) return ''
  if (!email.value.trim()) return 'Enter your email address.'
  // A basic shape check only; Supabase decides whether the address is accepted.
  if (!/^[^\s@]+@[^\s@]+$/.test(email.value.trim())) {
    return 'Enter an email address like name@example.com.'
  }
  return ''
})

const passwordError = computed(() => {
  if (!triedSubmit.value) return ''
  if (!password.value) return isSignUp.value ? 'Choose a password.' : 'Enter your password.'
  if (isSignUp.value && password.value.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`
  }
  return ''
})

const passwordDescribedBy = computed(
  () =>
    [isSignUp.value && 'auth-password-hint', passwordError.value && 'auth-password-error']
      .filter(Boolean)
      .join(' ') || undefined,
)

// Also covers an existing session being restored after this page opened, and signing in from
// another tab.
watch(
  currentUser,
  (user) => {
    if (user) router.replace(returnPath.value)
  },
  { immediate: true },
)

// Both modes share this component, so switching between them keeps the typed email but nothing
// else.
watch(
  () => props.mode,
  () => {
    password.value = ''
    triedSubmit.value = false
    formError.value = ''
    confirmationSentTo.value = ''
  },
)

async function submit() {
  if (busy.value) return
  triedSubmit.value = true
  formError.value = ''
  if (emailError.value || passwordError.value) {
    document.getElementById(emailError.value ? 'auth-email' : 'auth-password')?.focus()
    return
  }

  // When a session starts, from signing in or from a sign-up without email confirmation, the
  // currentUser watcher leaves this page.
  busy.value = true
  try {
    const address = email.value.trim()
    if (!isSignUp.value) {
      await signIn(address, password.value)
      return
    }
    const confirmationUrl = new URL(router.resolve(returnPath.value).href, window.location.origin)
    const result = await signUp(address, password.value, confirmationUrl.href)
    if (result === 'confirm-email') {
      confirmationSentTo.value = address
      password.value = ''
      await nextTick()
      heading.value?.focus()
    }
  } catch (error) {
    formError.value = authErrorMessage(error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <DashboardLayout>
    <div class="page auth">
      <h1 ref="heading" class="page-title" tabindex="-1">
        {{ confirmationSentTo ? 'Check your email' : isSignUp ? 'Create an account' : 'Sign in' }}
      </h1>

      <p v-if="!supabase" class="panel" role="alert">
        Accounts aren’t available yet: this copy of VerschenkMap isn’t connected to a Supabase
        project.
      </p>

      <section v-else-if="confirmationSentTo" class="panel list-message">
        <span class="list-message-icon"><MailIcon :size="24" aria-hidden="true" /></span>
        <p class="confirmation">
          We sent a confirmation link to <strong>{{ confirmationSentTo }}</strong
          >. Open it to activate your account and sign in.
        </p>
        <p class="hint">No email after a few minutes? Check your spam folder.</p>
      </section>

      <div v-else class="auth-card">
        <form class="auth-form" novalidate @submit.prevent="submit">
          <label class="field-label" for="auth-email">Email</label>
          <input
            id="auth-email"
            v-model="email"
            class="field-input"
            type="email"
            autocomplete="email"
            spellcheck="false"
            :aria-invalid="!!emailError"
            :aria-describedby="emailError ? 'auth-email-error' : undefined"
          />
          <p v-if="emailError" id="auth-email-error" class="field-error">{{ emailError }}</p>

          <label class="field-label" for="auth-password">Password</label>
          <input
            id="auth-password"
            v-model="password"
            class="field-input"
            type="password"
            :autocomplete="isSignUp ? 'new-password' : 'current-password'"
            :aria-invalid="!!passwordError"
            :aria-describedby="passwordDescribedBy"
          />
          <p v-if="isSignUp" id="auth-password-hint" class="hint">
            At least {{ PASSWORD_MIN_LENGTH }} characters.
          </p>
          <p v-if="passwordError" id="auth-password-error" class="field-error">
            {{ passwordError }}
          </p>

          <p v-if="formError" class="field-error form-error" role="alert">{{ formError }}</p>

          <!-- aria-disabled rather than disabled, so the button keeps focus while the request runs. -->
          <button class="button button-primary submit" type="submit" :aria-disabled="busy">
            <template v-if="isSignUp">{{ busy ? 'Creating account…' : 'Create account' }}</template>
            <template v-else>{{ busy ? 'Signing in…' : 'Sign in' }}</template>
          </button>
        </form>

        <section class="benefits" aria-labelledby="benefits-heading">
          <h2 id="benefits-heading" class="benefits-title">With an account you can</h2>
          <ul>
            <li v-for="benefit in BENEFITS" :key="benefit.text">
              <span class="benefit-icon">
                <component :is="benefit.icon" :size="18" aria-hidden="true" />
              </span>
              {{ benefit.text }}
            </li>
          </ul>
          <p class="without">Exploring the map and drafting a posting work without one.</p>
        </section>
      </div>

      <p v-if="supabase" class="switch">
        <template v-if="confirmationSentTo">
          Already confirmed?
          <RouterLink :to="{ name: 'sign-in', query: route.query }">Sign in</RouterLink>
        </template>
        <template v-else-if="isSignUp">
          Already have an account?
          <RouterLink :to="{ name: 'sign-in', query: route.query }">Sign in</RouterLink>
        </template>
        <template v-else>
          No account yet?
          <RouterLink :to="{ name: 'sign-up', query: route.query }">Create one</RouterLink>
        </template>
      </p>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.auth {
  max-width: 52rem;
}

.auth-card {
  display: grid;
  gap: 0.375rem;
  padding: 0.375rem;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-container);
}

@media (width >= 60rem) {
  .auth-card {
    grid-template-columns: minmax(0, 1fr) 20rem;
  }
}

.auth-form {
  display: grid;
  align-content: center;
  padding: 1.5rem;
}

.auth-form .field-label:first-child {
  margin-top: 0;
}

.form-error {
  margin-top: 0.75rem;
}

.submit {
  margin-top: 1.25rem;
}

.benefits {
  padding: 1.5rem;
  background: var(--color-accent);
  border-radius: var(--radius-tile);
}

.benefits-title {
  margin: 0;
  font-size: 1.625rem;
  line-height: 1.1;
  letter-spacing: -0.03em;
}

.benefits ul {
  display: grid;
  gap: 0.75rem;
  margin: 1.5rem 0;
  padding: 0;
  list-style: none;
}

.benefits li {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  font-weight: 600;
  line-height: 1.3;
}

.benefit-icon {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  color: var(--color-accent);
  background: var(--color-black);
  border-radius: 50%;
}

.without {
  margin: 0;
  font-size: 0.875rem;
}

.confirmation {
  overflow-wrap: anywhere;
}

.switch {
  margin: 1rem 0 0;
}

.switch a {
  font-weight: 600;
  color: inherit;
  text-underline-offset: 0.2em;
}

@media (width < 48rem) {
  .auth-form,
  .benefits {
    padding: 1rem;
  }
}
</style>
