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
import { answeredChanges, trackChange } from '@/accountChanges'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import { focusPageHeading } from '@/components/layout/focusPageHeading'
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
  type SavedPostings,
  type SaveOutcome,
} from './savedPostings'
import { unseenSaveAccount } from './unseenSave'

// `userId` is the account the entries belong to; removals and reports are sent as that account.
type SavedState =
  | { status: 'loading' }
  | { status: 'failed' }
  | ({ status: 'loaded'; userId: string } & SavedPostings)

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
// The changes answered when the latest read started; it may miss any answered since.
let readAt = 0
const trackReport = reportTracker()

const statusMessage = computed(() => {
  const current = state.value
  // A failure is reported by the alert below instead.
  if (current.status !== 'loaded')
    return current.status === 'loading' ? 'Loading your saved items…' : ''
  const { entries, total } = current
  if (total === 0) return 'You haven’t saved any postings yet.'
  if (entries.length < total) return `The newest ${entries.length} of ${total} saved postings.`
  return `${total} saved ${total === 1 ? 'posting' : 'postings'}, newest saved first.`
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

function withoutItem(entries: SavedPosting[], itemId: string) {
  return entries.map((entry): SavedPosting => {
    if (entry.status !== 'listed') return entry
    const posting = withoutItems(entry.posting, new Set([itemId]))
    if (posting) return { ...entry, posting }
    return { status: 'unavailable', id: entry.id, savedAt: entry.savedAt }
  })
}

const answered = () => answeredChanges(currentUser.value?.id, 'saved', 'reports', 'postings')

// Keeps what is shown until the entries arrive, and if they can't be read.
async function readSaved() {
  request?.abort()
  request = undefined
  const userId = currentUser.value?.id
  if (!userId) return

  const current = new AbortController()
  request = current
  readAt = answered()
  let saved: SavedPostings
  try {
    saved = await fetchSavedPostings(userId, current.signal)
  } catch {
    if (current === request && state.value.status === 'loading') state.value = { status: 'failed' }
    return
  }
  if (current !== request || readAt !== answered()) return
  request = undefined
  if (unseenSaveAccount.value === userId) unseenSaveAccount.value = undefined
  const focused = document.activeElement
  state.value = { status: 'loaded', userId, ...saved }
  await nextTick()
  if (focused && !focused.isConnected) focusPageHeading(heading.value)
}

// Resets to loading first, so one account's saved items are never shown while another's load.
function loadSaved() {
  state.value = { status: 'loading' }
  removalErrors.clear()
  void readSaved()
}

// The retry button disappears while loading, so focus moves to the heading.
function retry() {
  notice.value = ''
  focusPageHeading(heading.value)
  loadSaved()
}

// A reported item leaves its posting at once; a posting left without items becomes unavailable,
// which also closes its dialog.
function reportItem(userId: string, postingId: string): ReportItem {
  return trackReport(userId, async (item, sendThanks) => {
    const outcome = await trackChange(
      userId,
      'reports',
      reportCollection(userId, item.id, sendThanks),
    )
    const current = state.value
    if (removesItem(outcome) && current.status === 'loaded') {
      state.value = { ...current, entries: withoutItem(current.entries, item.id) }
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
  const outcome = await trackChange(userId, 'saved', removeSavedPosting(userId, entry.id))
  removing.delete(key)
  const current = state.value
  if (current.status !== 'loaded' || current.userId !== userId) return
  if (outcome.status !== 'removed') {
    removalErrors.set(entry.id, removalError(outcome))
    return
  }
  // Focus on the card would be lost with it; closing the dialog moves focus itself.
  const hadFocus = Boolean(document.activeElement?.closest(`[data-saved="${entry.id}"]`))
  state.value = {
    ...current,
    entries: current.entries.filter(({ id }) => id !== entry.id),
    total: current.total - 1,
  }
  notice.value =
    entry.status === 'listed'
      ? `Removed “${postingTitle(entry.posting)}” from your Saved items.`
      : 'Removed the posting that’s no longer available from your Saved items.'
  if (hadFocus) focusPageHeading(heading.value)
}

// The dialog goes away with its entry: closed, removed, no longer listed, or the list reloading.
// After rendering, when it is known whether the card that opened it still exists.
watch(
  selectedEntry,
  (entry) => {
    if (entry) return
    selectedId.value = undefined
    if (opener?.isConnected) opener.focus()
    else focusPageHeading(heading.value)
    opener = undefined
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
    loadSaved()
  },
  { immediate: true },
)

// Not while the dialog is open: an unconfirmed report in it can still be sent again.
watch([answered, () => !!selectedEntry.value], ([count, open]) => {
  if (!open && readAt !== count) void readSaved()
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
    <header class="page-header">
      <div class="page-heading">
        <h1 ref="heading" class="page-title" tabindex="-1">Saved items</h1>
        <p class="hint" role="status">{{ statusMessage }}</p>
      </div>
    </header>

    <div class="page page-wide">
      <p :class="['saved-notice', { notice }]" role="status">{{ notice }}</p>

      <ul v-if="state.status === 'loading'" class="saved-list" aria-hidden="true">
        <li v-for="n in 3" :key="n" class="skeleton"></li>
      </ul>

      <div v-else-if="state.status === 'failed'" class="panel list-message">
        <p class="field-error" role="alert">
          Your saved items couldn’t be loaded. Check your connection and try again.
        </p>
        <button class="button button-secondary" type="button" @click="retry">
          <RotateCwIcon :size="18" aria-hidden="true" />
          Try again
        </button>
      </div>

      <div v-else-if="state.entries.length === 0" class="panel list-message">
        <span class="list-message-icon"><BookmarkIcon :size="24" aria-hidden="true" /></span>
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
            class="button danger"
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
.saved-notice {
  margin-bottom: 1.25rem;
}

.saved-notice:empty {
  margin: 0;
}

.saved-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(18rem, 100%), 1fr));
  gap: 1.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.removal-error {
  flex-basis: 100%;
  order: 1;
  margin: 0;
}
</style>
