<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { PackageCheckIcon, PackageIcon, RotateCwIcon, SquarePlusIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import OwnPostingCard from './OwnPostingCard.vue'
import {
  displayStatus,
  fetchOwnPostings,
  type OwnPosting,
  type OwnPostingsState,
} from './ownPostings'

const props = defineProps<{
  // Postings with an available item, or those whose items are all taken.
  show: 'posted' | 'taken'
}>()

const emit = defineEmits<{ state: [state: OwnPostingsState] }>()

const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const state = shallowRef<OwnPostingsState>({ status: 'loading' })
// The outcome of a withdrawal or an unconfirmed change, whose card is gone afterwards.
const notice = ref('')
// The request in flight, aborted when a newer one starts or this section unmounts.
let request: AbortController | undefined

const statusMessage = computed(() => {
  const current = state.value
  // A failure is reported by the alert below instead.
  if (current.status !== 'loaded')
    return current.status === 'loading' ? 'Loading your postings…' : ''
  const count = shown.value.length
  if (props.show === 'taken') {
    return count === 0
      ? 'No posting has all its items taken yet.'
      : `${count} ${count === 1 ? 'posting' : 'postings'} with every item taken.`
  }
  if (count === 0) return 'You have no postings on the map.'
  return `${count} ${count === 1 ? 'posting' : 'postings'}.`
})

function isActive({ items }: OwnPosting) {
  return items.some((item) => item.status === 'available')
}

function isShown(posting: OwnPosting) {
  return isActive(posting) === (props.show === 'posted')
}

const postings = computed(() => (state.value.status === 'loaded' ? state.value.postings : []))
const shown = computed(() => postings.value.filter(isShown))

function countItems(status: ReturnType<typeof displayStatus>) {
  return postings.value
    .filter(isActive)
    .flatMap(({ items }) => items)
    .filter((item) => displayStatus(item) === status).length
}

const reportedCount = computed(() => countItems('reported'))
const takenInPostedCount = computed(() => countItems('taken'))

watch(state, (current) => emit('state', current))

// A notice belongs to the list it appeared above.
watch(
  () => props.show,
  () => (notice.value = ''),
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

async function updatePosting(id: string, update: (posting: OwnPosting) => OwnPosting) {
  const current = state.value
  if (current.status !== 'loaded') return
  const postings = current.postings.map((posting) =>
    posting.id === id ? update(posting) : posting,
  )
  state.value = { ...current, postings }

  const wasActive = current.postings.some((posting) => posting.id === id && isActive(posting))
  const updated = postings.find((posting) => posting.id === id)
  if (!wasActive || !updated || isActive(updated)) return
  // Its card, with the focused button, leaves this list.
  notice.value = 'Everything in that posting is taken. You find it under Taken items now.'
  await nextTick()
  if (props.show === 'posted') heading.value?.focus()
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
      {{ show === 'taken' ? 'Taken items' : 'Posted items' }}
    </h2>
    <div class="postings-status">
      <p class="hint" role="status">{{ statusMessage }}</p>
      <p v-if="show === 'taken' && takenInPostedCount" class="hint">
        {{ takenInPostedCount }} more taken
        {{ takenInPostedCount === 1 ? 'item is' : 'items are' }} under Posted items, in postings
        that still have other items.
      </p>
      <p v-if="show === 'posted' && reportedCount" class="hint">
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

    <div v-else-if="show === 'taken' && shown.length === 0" class="panel list-message">
      <span class="list-message-icon"><PackageCheckIcon :size="24" aria-hidden="true" /></span>
      <p>
        A posting moves here once you’ve marked all its items as taken. Items a finder reported
        collected stay under Posted items until you do.
      </p>
    </div>

    <div v-else-if="shown.length === 0" class="panel list-message">
      <span class="list-message-icon"><PackageIcon :size="24" aria-hidden="true" /></span>
      <p>Items you give away appear here, where you can edit them and mark them as taken.</p>
      <RouterLink class="button button-primary" :to="{ name: 'post' }">
        <SquarePlusIcon :size="18" aria-hidden="true" />
        Post free items
      </RouterLink>
    </div>

    <!-- One list for both tabs, so a card keeps its open forms when it moves to the other one. -->
    <div v-if="state.status === 'loaded'" v-show="shown.length" class="postings">
      <OwnPostingCard
        v-for="posting in state.postings"
        v-show="isShown(posting)"
        :key="posting.id"
        :user-id="state.userId"
        :posting="posting"
        @updated="updatePosting(posting.id, $event)"
        @withdrawn="removePosting(posting.id, $event)"
        @unconfirmed="reconcile"
      />
    </div>
  </section>
</template>

<style scoped>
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
</style>
