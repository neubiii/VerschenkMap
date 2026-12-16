<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { RotateCwIcon, SquarePlusIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import OwnPostingCard from './OwnPostingCard.vue'
import { fetchOwnPostings, type OwnPosting } from './ownPostings'

// `userId` is the account the postings belong to; their cards send every change as that account.
type PostingsState =
  { status: 'loading' | 'failed' } | { status: 'loaded'; userId: string; postings: OwnPosting[] }

const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const state = shallowRef<PostingsState>({ status: 'loading' })
// The outcome of a withdrawal or an unconfirmed change, whose card is gone afterwards.
const notice = ref('')
// The request in flight, aborted when a newer one starts or this section unmounts.
let request: AbortController | undefined

const statusMessage = computed(() => {
  const current = state.value
  // A failure is reported by the alert below instead.
  if (current.status !== 'loaded')
    return current.status === 'loading' ? 'Loading your postings…' : ''
  const count = current.postings.length
  if (count === 0) return 'You haven’t published any postings yet.'
  return `${count} ${count === 1 ? 'posting' : 'postings'}, newest first.`
})

// Resets to loading first, so one account's postings are never shown while another's load.
// Returns whether the postings loaded, or undefined if a newer read or account replaced this one.
async function loadPostings(): Promise<boolean | undefined> {
  request?.abort()
  request = undefined
  state.value = { status: 'loading' }
  const userId = currentUser.value?.id
  if (!userId) return undefined

  const current = new AbortController()
  request = current
  try {
    const postings = await fetchOwnPostings(userId, current.signal)
    if (current !== request) return undefined
    state.value = { status: 'loaded', userId, postings }
    return true
  } catch {
    if (current !== request) return undefined
    state.value = { status: 'failed' }
    return false
  }
}

function updatePosting(id: string, update: (posting: OwnPosting) => OwnPosting) {
  const current = state.value
  if (current.status !== 'loaded') return
  const postings = current.postings.map((posting) =>
    posting.id === id ? update(posting) : posting,
  )
  state.value = { ...current, postings }
}

// Its card disappears, so focus moves to the heading, next to the notice.
function removePosting(id: string, photosRemoved: boolean) {
  const current = state.value
  if (current.status !== 'loaded') return
  state.value = { ...current, postings: current.postings.filter((posting) => posting.id !== id) }
  notice.value = photosRemoved
    ? 'Posting withdrawn.'
    : 'Posting withdrawn. Its photos couldn’t be deleted, so they may stay reachable at their old links.'
  heading.value?.focus()
}

// Reading the postings again shows what was actually saved. The notice waits for the read, so it
// says whether that worked; a read replaced by a newer one or another account sets none.
async function reconcile() {
  notice.value = ''
  heading.value?.focus()
  const loaded = await loadPostings()
  if (loaded === undefined) return
  notice.value = loaded
    ? 'Your change couldn’t be confirmed, so your postings were loaded again to show their current state.'
    : 'Your change couldn’t be confirmed, and your postings couldn’t be loaded again to check it.'
}

// The retry button disappears while loading, so focus moves to the section heading.
function retry() {
  notice.value = ''
  heading.value?.focus()
  void loadPostings()
}

// Also when another account signs in, for example in another tab.
watch(
  () => currentUser.value?.id,
  () => {
    notice.value = ''
    void loadPostings()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  request?.abort()
  request = undefined
})
</script>

<template>
  <section class="my-postings" aria-labelledby="my-postings-heading">
    <h2 id="my-postings-heading" ref="heading" class="my-postings-title" tabindex="-1">
      My postings
    </h2>
    <div>
      <p class="hint" role="status">{{ statusMessage }}</p>
      <p class="notice" role="status">{{ notice }}</p>
    </div>

    <div v-if="state.status === 'failed'" class="postings-error">
      <p class="field-error" role="alert">
        Your postings couldn’t be loaded. Check your connection and try again.
      </p>
      <button class="button" type="button" @click="retry">
        <RotateCwIcon :size="18" aria-hidden="true" />
        Try again
      </button>
    </div>

    <RouterLink
      v-else-if="state.status === 'loaded' && state.postings.length === 0"
      class="button button-primary"
      :to="{ name: 'post' }"
    >
      <SquarePlusIcon :size="18" aria-hidden="true" />
      Post free items
    </RouterLink>

    <ol v-else-if="state.status === 'loaded'" class="postings">
      <li v-for="posting in state.postings" :key="posting.id">
        <OwnPostingCard
          :user-id="state.userId"
          :posting="posting"
          @updated="updatePosting(posting.id, $event)"
          @withdrawn="removePosting(posting.id, $event)"
          @unconfirmed="reconcile"
        />
      </li>
    </ol>
  </section>
</template>

<style scoped>
.my-postings {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  margin-top: 2rem;
}

.my-postings-title {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.3;
}

/* Focus is moved here programmatically; it is not a control, so it needs no focus ring. */
.my-postings-title:focus {
  outline: none;
}

.notice {
  margin: 0;
  font-weight: 600;
}

.postings-error {
  display: grid;
  gap: 0.5rem;
  justify-items: start;
}

.postings-error .field-error {
  margin: 0;
}

.postings {
  display: grid;
  gap: 1rem;
  width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}

@media (width < 48rem) {
  .my-postings {
    margin-top: 1.5rem;
  }
}
</style>
