<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { ArrowDownIcon, PackageIcon, RotateCwIcon, SquarePlusIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import OwnPostingCard from './OwnPostingCard.vue'
import {
  displayStatus,
  fetchOwnPostings,
  type OwnPosting,
  type OwnPostingsState,
} from './ownPostings'
import { pendingReportsText, setPendingReports } from './pendingReports'

const emit = defineEmits<{ state: [state: OwnPostingsState] }>()

const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const state = shallowRef<OwnPostingsState>({ status: 'loading' })
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
// The outcome of an edit, a withdrawal or an unconfirmed change.
const notice = ref('')
// The request in flight, aborted when a newer one starts or this section unmounts.
let request: AbortController | undefined

const statusMessage = computed(() => {
  const current = state.value
  // A failure is reported by the alert below instead.
  if (current.status !== 'loaded')
    return current.status === 'loading' ? 'Loading your postings…' : ''
  const count = current.postings.length
  if (count === 0) return 'You have no postings yet.'
  return `${count} ${count === 1 ? 'posting' : 'postings'}.`
})

const reported = computed(() => {
  if (state.value.status !== 'loaded') return []
  return state.value.postings
    .map(({ id, createdAt, items }) => ({
      id,
      createdAt,
      count: items.filter((item) => displayStatus(item) === 'reported').length,
    }))
    .filter(({ count }) => count > 0)
})

watch(state, (current) => {
  emit('state', current)
  if (current.status !== 'loaded') return
  setPendingReports(
    current.userId,
    reported.value.reduce((total, { count }) => total + count, 0),
  )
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

function showPosting(id: string) {
  const title = document.getElementById(`posting-${id}-title`)
  title?.focus({ preventScroll: true })
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  title?.closest('article')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' })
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

// Set by the editor when it returns here, and cleared so that reloading doesn't show it again.
onMounted(() => {
  if (!history.state?.postingSaved) return
  history.replaceState({ ...history.state, postingSaved: undefined }, '')
  notice.value = 'Your changes were saved.'
  heading.value?.focus()
})

onBeforeUnmount(() => {
  request?.abort()
  request = undefined
})
</script>

<template>
  <section class="my-postings" aria-labelledby="my-postings-heading">
    <h2 id="my-postings-heading" ref="heading" class="my-postings-title" tabindex="-1">
      Posted items
    </h2>
    <div class="postings-status">
      <p class="hint" role="status">{{ statusMessage }}</p>
      <p :class="{ notice }" role="status">{{ notice }}</p>
    </div>

    <section v-if="reported.length" class="reports" aria-labelledby="reports-heading">
      <h3 id="reports-heading" class="reports-title">Collection reports</h3>
      <p class="hint">Confirm collected items or dismiss incorrect reports.</p>
      <ul class="report-list">
        <li v-for="{ id, createdAt, count } in reported" :key="id">
          <button class="report" type="button" @click="showPosting(id)">
            <span>
              <strong class="report-count">{{ pendingReportsText(count) }}</strong>
              <span class="hint">Posting from {{ dateFormat.format(createdAt) }}</span>
            </span>
            <ArrowDownIcon :size="16" aria-hidden="true" />
          </button>
        </li>
      </ul>
    </section>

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
      <OwnPostingCard
        v-for="posting in state.postings"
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

.reports {
  margin-bottom: 1.25rem;
  padding: 0.875rem 1rem 1rem;
  background: var(--color-accent-soft);
  border: 1px solid var(--color-accent);
  border-radius: var(--radius-panel);
}

.reports-title {
  margin: 0;
  font-size: 1rem;
  line-height: 1.3;
}

.report-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(16rem, 100%), 1fr));
  gap: 0.5rem;
  margin: 0.75rem 0 0;
  padding: 0;
  list-style: none;
}

.report {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: var(--control-size);
  padding: 0.5rem 0.75rem;
  font: inherit;
  color: inherit;
  text-align: start;
  cursor: pointer;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
  transition:
    background-color var(--transition),
    scale var(--transition);
}

.report svg {
  flex-shrink: 0;
}

.report-count {
  display: block;
  font-size: 0.9375rem;
  line-height: 1.3;
}

@media (hover: hover) {
  .report:hover {
    background: var(--color-accent-light);
  }
}

.report:active {
  scale: var(--press-scale);
}

.postings {
  display: grid;
  gap: 1.25rem;
}
</style>
