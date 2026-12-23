<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import { BookmarkIcon, BookmarkXIcon, MapIcon, RotateCwIcon } from '@lucide/vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import { useAuthStore } from '@/features/auth/authStore'
import {
  removesItem,
  reportCollection,
  reportMessage,
  reportTracker,
  type ReportItem,
} from './collectionReport'
import { withoutItems } from './listing'
import PostingDetails from './PostingDetails.vue'
import PostingDialog from './PostingDialog.vue'
import { postingTitle } from './postingText'
import SavedPostingCard from './SavedPostingCard.vue'
import {
  fetchSavedPostings,
  removeSavedPosting,
  type SavedPosting,
  type SaveOutcome,
} from './savedPostings'
import { unseenSaveAccount } from './unseenSave'

// `userId` is the account the entries belong to; removals and reports are sent as that account.
type SavedState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'loaded'; userId: string; entries: SavedPosting[] }

const route = useRoute()
const router = useRouter()
const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const state = shallowRef<SavedState>({ status: 'loading' })
// Outcomes whose card or dialog is gone: removals, and reports answered after their dialog closed.
const notice = ref('')
// Removals in flight, by account and posting.
const removing = reactive(new Set<string>())
const removalErrors = reactive(new Map<string, string>())
const selectedId = ref<string>()
// The card button that opened the dialog, focused again when it closes if it still exists.
let opener: HTMLElement | undefined
// The read in flight, aborted when a newer one starts or this page unmounts.
let request: AbortController | undefined
// Items reported, or found no longer listed, since the current read started, which may still
// return them.
const unlistedItems = new Set<string>()
// Removals confirmed since the current read started, by account and posting, which that read may
// still return.
const removedPostings = new Set<string>()
const trackReport = reportTracker()

const statusMessage = computed(() => {
  const current = state.value
  // A failure is reported by the alert below instead.
  if (current.status !== 'loaded')
    return current.status === 'loading' ? 'Loading your saved items…' : ''
  const count = current.entries.length
  if (count === 0) return 'You haven’t saved any postings yet.'
  return `${count} saved ${count === 1 ? 'posting' : 'postings'}, newest saved first.`
})

const selectedEntry = computed(() => {
  const current = state.value
  if (current.status !== 'loaded') return undefined
  const entry = current.entries.find(({ id }) => id === selectedId.value)
  return entry?.status === 'listed' ? entry : undefined
})

function accountKey(userId: string, id: string) {
  return `${userId}/${id}`
}

function isRemoving(userId: string, id: string) {
  return removing.has(accountKey(userId, id))
}

function listedOnly(entries: SavedPosting[]) {
  if (!unlistedItems.size) return entries
  return entries.map((entry): SavedPosting => {
    if (entry.status !== 'listed') return entry
    const posting = withoutItems(entry.posting, unlistedItems)
    if (posting) return { ...entry, posting }
    return { status: 'unavailable', id: entry.id, savedAt: entry.savedAt }
  })
}

// Resets to loading first, so one account's saved items are never shown while another's load.
async function loadSaved() {
  request?.abort()
  request = undefined
  state.value = { status: 'loading' }
  unlistedItems.clear()
  removedPostings.clear()
  removalErrors.clear()
  const userId = currentUser.value?.id
  if (!userId) return

  const current = new AbortController()
  request = current
  try {
    const entries = await fetchSavedPostings(userId, current.signal)
    if (current !== request) return
    request = undefined
    const kept = entries.filter(({ id }) => !removedPostings.has(accountKey(userId, id)))
    state.value = { status: 'loaded', userId, entries: listedOnly(kept) }
  } catch {
    if (current === request) state.value = { status: 'failed' }
  }
}

// The retry button disappears while loading, so focus moves to the heading.
function retry() {
  notice.value = ''
  heading.value?.focus()
  void loadSaved()
}

// A reported item leaves its posting without reading the list again; a posting left without items
// becomes unavailable, which also closes its dialog.
function reportItem(userId: string, postingId: string): ReportItem {
  return trackReport(userId, async (item, sendThanks) => {
    const outcome = await reportCollection(userId, item.id, sendThanks)
    if (removesItem(outcome)) {
      unlistedItems.add(item.id)
      const current = state.value
      if (current.status === 'loaded') {
        state.value = { ...current, entries: listedOnly(current.entries) }
      }
    }
    await nextTick()
    // An open dialog shows the outcome itself, and it is never shown to an account signed in since.
    if (selectedId.value !== postingId && currentUser.value?.id === userId) {
      notice.value = reportMessage(outcome, item, sendThanks)
    }
    return outcome
  })
}

function openPosting(postingId: string, target: HTMLElement) {
  notice.value = ''
  opener = target
  selectedId.value = postingId
}

function removalError(outcome: SaveOutcome) {
  return outcome.status === 'signed-out'
    ? 'Your sign-in has ended. Sign in again to remove it.'
    : 'It couldn’t be removed. Trying again is safe.'
}

// The card is removed only once the removal is confirmed. Removing is idempotent, so a retry after
// an unclear answer is safe.
async function remove(userId: string, entry: SavedPosting) {
  const key = accountKey(userId, entry.id)
  if (removing.has(key)) return
  removing.add(key)
  removalErrors.delete(entry.id)
  const outcome = await removeSavedPosting(userId, entry.id)
  removing.delete(key)
  if (outcome.status === 'removed') removedPostings.add(key)
  const current = state.value
  if (current.status !== 'loaded' || current.userId !== userId) return
  if (outcome.status !== 'removed') {
    removalErrors.set(entry.id, removalError(outcome))
    return
  }
  // Focus on the card would be lost with it; closing the dialog moves focus itself.
  const hadFocus = Boolean(document.activeElement?.closest(`[data-saved="${entry.id}"]`))
  state.value = { ...current, entries: current.entries.filter(({ id }) => id !== entry.id) }
  notice.value =
    entry.status === 'listed'
      ? `Removed “${postingTitle(entry.posting)}” from your Saved items.`
      : 'Removed the posting that’s no longer available from your Saved items.'
  if (hadFocus) heading.value?.focus()
}

// The dialog goes away with its entry: closed, removed, no longer listed, or the list reloading.
// After rendering, when it is known whether the card that opened it still exists.
watch(
  selectedEntry,
  (entry) => {
    if (entry) return
    selectedId.value = undefined
    const target = opener?.isConnected ? opener : heading.value
    opener = undefined
    target?.focus()
  },
  { flush: 'post' },
)

// Also when another account signs in, for example in another tab.
watch(
  () => currentUser.value?.id,
  (userId) => {
    if (userId && unseenSaveAccount.value === userId) unseenSaveAccount.value = undefined
    notice.value = ''
    selectedId.value = undefined
    void loadSaved()
  },
  { immediate: true },
)

// A save from the map confirmed while this page is open, such as one sent just before leaving the
// map. The cards disappear while loading, so focus on one moves to the heading.
watch(unseenSaveAccount, (userId) => {
  if (!userId || userId !== currentUser.value?.id) return
  unseenSaveAccount.value = undefined
  const hadFocus = Boolean(document.activeElement?.closest('[data-saved]'))
  void loadSaved()
  if (hadFocus) heading.value?.focus()
})

// Covers signing out here or in another tab, and a session that can no longer be refreshed.
watch(currentUser, (user) => {
  if (!user) router.replace({ name: 'sign-in', query: { redirect: route.path } })
})

onBeforeUnmount(() => {
  request?.abort()
  request = undefined
})
</script>

<template>
  <DashboardLayout>
    <div class="page page-wide">
      <h1 ref="heading" class="page-title" tabindex="-1">Saved items</h1>
      <div class="saved-status">
        <p class="hint" role="status">{{ statusMessage }}</p>
        <p :class="{ notice }" role="status">{{ notice }}</p>
      </div>

      <ul v-if="state.status === 'loading'" class="saved-list" aria-hidden="true">
        <li v-for="n in 3" :key="n" class="skeleton"></li>
      </ul>

      <div v-else-if="state.status === 'failed'" class="panel saved-message">
        <p class="field-error" role="alert">
          Your saved items couldn’t be loaded. Check your connection and try again.
        </p>
        <button class="button button-secondary" type="button" @click="retry">
          <RotateCwIcon :size="18" aria-hidden="true" />
          Try again
        </button>
      </div>

      <div v-else-if="state.entries.length === 0" class="panel saved-message">
        <span class="saved-message-icon"><BookmarkIcon :size="24" aria-hidden="true" /></span>
        <p>Open a posting on the map and choose “Save posting” to keep it here.</p>
        <RouterLink class="button button-primary" :to="{ name: 'explore' }">
          <MapIcon :size="18" aria-hidden="true" />
          Explore free items
        </RouterLink>
      </div>

      <ol v-else class="saved-list">
        <!-- While its dialog is open, the dialog shows the removal error instead. -->
        <SavedPostingCard
          v-for="entry in state.entries"
          :key="entry.id"
          :entry="entry"
          :removing="isRemoving(state.userId, entry.id)"
          :removal-error="selectedId === entry.id ? undefined : removalErrors.get(entry.id)"
          @open="openPosting(entry.id, $event)"
          @remove="remove(state.userId, entry)"
        />
      </ol>
    </div>

    <PostingDialog
      v-if="selectedEntry && state.status === 'loaded'"
      :key="selectedEntry.id"
      :label="postingTitle(selectedEntry.posting)"
      @close="selectedId = undefined"
    >
      <PostingDetails
        :posting="selectedEntry.posting"
        :own="selectedEntry.own"
        :report="selectedEntry.own ? undefined : reportItem(state.userId, selectedEntry.id)"
        @close="selectedId = undefined"
      >
        <template #actions>
          <button
            class="button"
            type="button"
            :aria-disabled="isRemoving(state.userId, selectedEntry.id) || undefined"
            @click="remove(state.userId, selectedEntry)"
          >
            <BookmarkXIcon :size="18" aria-hidden="true" />
            {{
              isRemoving(state.userId, selectedEntry.id) ? 'Removing…' : 'Remove from Saved items'
            }}
          </button>
          <p
            v-if="removalErrors.has(selectedEntry.id)"
            class="field-error removal-error"
            role="alert"
          >
            {{ removalErrors.get(selectedEntry.id) }}
          </p>
        </template>
      </PostingDetails>
    </PostingDialog>
  </DashboardLayout>
</template>

<style scoped>
.saved-status {
  margin-bottom: 1.25rem;
}

.saved-status p {
  margin: 0;
}

.saved-status .notice {
  margin-top: 0.75rem;
  padding: 0.75rem 1rem;
  font-weight: 600;
  overflow-wrap: anywhere;
  background: var(--color-accent-soft);
  border-radius: var(--radius-control);
}

.saved-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(18rem, 100%), 1fr));
  gap: 1.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.skeleton {
  height: 15rem;
  background: var(--color-surface);
  border-radius: var(--radius-container);
}

@media (prefers-reduced-motion: no-preference) {
  .skeleton {
    animation: skeleton 1s ease-in-out infinite alternate;
  }
}

@keyframes skeleton {
  to {
    opacity: 0.45;
  }
}

.saved-message {
  display: grid;
  gap: 1rem;
  justify-items: center;
  padding: 3rem 1.5rem;
  text-align: center;
}

.saved-message p {
  max-width: 24rem;
  margin: 0;
}

.saved-message-icon {
  display: grid;
  place-items: center;
  width: 3.5rem;
  height: 3.5rem;
  background: var(--color-accent);
  border-radius: 50%;
}

.removal-error {
  flex-basis: 100%;
  order: 1;
  margin: 0;
}
</style>
