<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowReactive,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { storeToRefs } from 'pinia'
import { ArrowDownIcon, PackageIcon, RotateCwIcon, SquarePlusIcon } from '@lucide/vue'
import { answeredChanges } from '@/accountChanges'
import { useAuthStore } from '@/features/auth/authStore'
import OwnPostingCard from './OwnPostingCard.vue'
import {
  displayStatus,
  fetchOwnPostings,
  type OwnPosting,
  type OwnPostings,
  type OwnPostingsState,
} from './ownPostings'
import { pendingReportsText, refreshPendingReports, setPendingReports } from './pendingReports'

const emit = defineEmits<{ state: [state: OwnPostingsState] }>()

const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const state = shallowRef<OwnPostingsState>({ status: 'loading' })
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
// The outcome of an edit or a withdrawal.
const notice = ref('')
// The check of a change that couldn't be confirmed. Separate, since it can overlap other outcomes.
const checkNotice = ref('')
// The postings whose cards are saving a change.
const changing = shallowReactive(new Set<string>())
// The request in flight, aborted when a newer one starts or this section unmounts.
let request: AbortController | undefined
// The changes answered when the latest read started; it may miss any answered since.
let readAt = 0
// Whether a change that couldn't be confirmed still needs a successful read to check it.
let checking = false

const statusMessage = computed(() => {
  const current = state.value
  // A failure is reported by the alert below instead.
  if (current.status !== 'loaded')
    return current.status === 'loading' ? 'Loading your postings…' : ''
  const { postings, total } = current
  if (total === 0) return 'You have no postings yet.'
  if (postings.length < total) return `The newest ${postings.length} of ${total} postings.`
  return `${total} ${total === 1 ? 'posting' : 'postings'}.`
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
  // Older postings that aren't shown may have reports too.
  if (current.postings.length < current.total) {
    void refreshPendingReports(current.userId)
    return
  }
  setPendingReports(
    current.userId,
    reported.value.reduce((total, { count }) => total + count, 0),
  )
})

const answered = () => answeredChanges(currentUser.value?.id, 'postings', 'reports')

// Shown cards aren't replaced while one is saving a change: a posting being withdrawn could be gone
// before its card reports the outcome. The change's answer starts a new read.
function mustWait() {
  return changing.size > 0
}

// A new change replaces earlier outcomes, but not those of changes it overlaps.
function setChanging(id: string, active: boolean) {
  if (!active) {
    changing.delete(id)
    return
  }
  if (!mustWait() && !checking) notice.value = checkNotice.value = ''
  changing.add(id)
}

// Keeps what is shown until the postings arrive, and if they can't be read.
async function readPostings() {
  request?.abort()
  request = undefined
  const userId = currentUser.value?.id
  if (!userId) return

  const current = new AbortController()
  request = current
  readAt = answered()
  let own: OwnPostings
  try {
    own = await fetchOwnPostings(userId, current.signal)
  } catch {
    if (current !== request) return
    request = undefined
    if (state.value.status === 'loading') state.value = { status: 'failed' }
    if (checking && !mustWait()) {
      checkNotice.value =
        'Your change couldn’t be confirmed, and your postings couldn’t be loaded again to check it. What you see may be out of date. Trying the change again is safe.'
    }
    return
  }
  if (current !== request) return
  request = undefined
  if (readAt !== answered() || mustWait()) return

  if (checking) {
    checkNotice.value =
      'Your change couldn’t be confirmed, so your postings were loaded again to show their current state.'
  }
  checking = false
  const focused = document.activeElement
  state.value = { status: 'loaded', userId, ...own }
  await nextTick()
  if (focused && !focused.isConnected) heading.value?.focus()
}

// Resets to loading first, so one account's postings are never shown while another's load.
function loadPostings() {
  state.value = { status: 'loading' }
  changing.clear()
  checking = false
  notice.value = checkNotice.value = ''
  void readPostings()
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
  state.value = {
    ...current,
    postings: current.postings.filter((posting) => posting.id !== id),
    total: current.total - 1,
  }
  const outcome = photosRemoved
    ? 'Posting withdrawn.'
    : 'Posting withdrawn. Its photos couldn’t be deleted, so they may stay reachable at their old links.'
  notice.value = [notice.value, outcome].filter(Boolean).join(' ')
  heading.value?.focus()
}

function showPosting(id: string) {
  const title = document.getElementById(`posting-${id}-title`)
  title?.focus({ preventScroll: true })
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  title?.closest('article')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' })
}

// Reading the postings again shows what was actually saved. The cards stay, since others may still be
// saving; the read then starts once they are done.
function reconcile() {
  checkNotice.value = 'Your change couldn’t be confirmed. Checking your postings…'
  heading.value?.focus()
  checking = true
  if (!mustWait()) void readPostings()
}

// The retry button disappears while loading, so focus moves to the section heading.
function retry() {
  heading.value?.focus()
  loadPostings()
}

// Also when another account signs in, for example in another tab.
watch(() => currentUser.value?.id, loadPostings, { immediate: true })

watch([answered, () => changing.size], () => {
  if (readAt !== answered() && !mustWait()) void readPostings()
})

function onVisibilityChange() {
  if (document.visibilityState === 'visible' && !mustWait()) void readPostings()
}

// Set by the editor when it returns here, and cleared so that reloading doesn't show it again.
onMounted(() => {
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (!history.state?.postingSaved) return
  history.replaceState({ ...history.state, postingSaved: undefined }, '')
  notice.value = 'Your changes were saved.'
  heading.value?.focus()
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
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
      <p :class="{ notice: checkNotice }" role="status">{{ checkNotice }}</p>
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
        @saving="setChanging(posting.id, $event)"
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
