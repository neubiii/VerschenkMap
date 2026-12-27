<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { PackageIcon, RotateCwIcon, SquarePlusIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import OwnPostingCard from './OwnPostingCard.vue'
import { displayStatus, fetchOwnPostings, type OwnPosting } from './ownPostings'

// `userId` is the account the postings belong to; their cards send every change as that account.
type PostingsState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'loaded'; userId: string; postings: OwnPosting[] }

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
  return `${count} ${count === 1 ? 'posting' : 'postings'}.`
})

// One list, active postings first, so a card that moves to Taken keeps its state and any open form.
const grouped = computed(() => {
  const postings = state.value.status === 'loaded' ? state.value.postings : []
  const isActive = ({ items }: OwnPosting) => items.some((item) => item.status === 'available')
  const active = postings.filter(isActive)
  return {
    postings: [...active, ...postings.filter((posting) => !isActive(posting))],
    activeCount: active.length,
  }
})

const reportedCount = computed(
  () =>
    grouped.value.postings
      .flatMap(({ items }) => items)
      .filter((item) => displayStatus(item) === 'reported').length,
)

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
    <div class="postings-status">
      <p class="hint" role="status">{{ statusMessage }}</p>
      <p v-if="reportedCount" class="hint">
        {{ reportedCount }} {{ reportedCount === 1 ? 'item was' : 'items were' }} reported
        collected. Check whether {{ reportedCount === 1 ? 'it’s' : 'they’re' }} gone.
      </p>
      <p :class="{ notice }" role="status">{{ notice }}</p>
    </div>

    <div v-if="state.status === 'loading'" class="postings" aria-hidden="true">
      <div v-for="n in 2" :key="n" class="skeleton"></div>
    </div>

    <div v-else-if="state.status === 'failed'" class="panel list-message">
      <p class="field-error" role="alert">
        Your postings couldn’t be loaded. Check your connection and try again.
      </p>
      <button class="button button-secondary" type="button" @click="retry">
        <RotateCwIcon :size="18" aria-hidden="true" />
        Try again
      </button>
    </div>

    <div v-else-if="state.postings.length === 0" class="panel list-message">
      <span class="list-message-icon"><PackageIcon :size="24" aria-hidden="true" /></span>
      <p>Items you give away appear here, where you can edit them and mark them as taken.</p>
      <RouterLink class="button button-primary" :to="{ name: 'post' }">
        <SquarePlusIcon :size="18" aria-hidden="true" />
        Post free items
      </RouterLink>
    </div>

    <div v-else class="postings">
      <div v-for="(posting, index) in grouped.postings" :key="posting.id">
        <h3 v-if="index === 0 || index === grouped.activeCount" class="group-title">
          {{ index < grouped.activeCount ? 'Active' : 'Taken' }}
        </h3>
        <OwnPostingCard
          :user-id="state.userId"
          :posting="posting"
          @updated="updatePosting(posting.id, $event)"
          @withdrawn="removePosting(posting.id, $event)"
          @unconfirmed="reconcile"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.my-postings {
  margin-top: 2rem;
}

.my-postings-title {
  margin: 0 0 0.25rem;
  font-size: 1.25rem;
  line-height: 1.3;
}

/* Focus is moved here programmatically; it is not a control, so it needs no focus ring. */
.my-postings-title:focus {
  outline: none;
}

.postings-status {
  margin-bottom: 1.25rem;
}

.postings-status p {
  margin: 0;
}

.postings-status .notice {
  margin-top: 0.75rem;
}

.postings {
  display: grid;
  gap: 1.25rem;
}

.group-title {
  margin: 0 0 0.625rem;
  font-size: 1rem;
  line-height: 1.3;
}

.postings > :not(:first-child) > .group-title {
  margin-top: 0.75rem;
}
</style>
