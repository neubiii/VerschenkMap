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
import {
  BookmarkXIcon,
  ClockIcon,
  ExternalLinkIcon,
  MapIcon,
  RotateCwIcon,
  SignpostIcon,
  UserIcon,
  XIcon,
} from '@lucide/vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import { useAuthStore } from '@/features/auth/authStore'
import { removesItem, reportCollection } from './collectionReport'
import { withoutItems } from './listing'
import SavedPostingCard from './SavedPostingCard.vue'
import {
  postingPreview,
  previewTitle,
  reportMessage,
  reportTracker,
  type IconName,
  type ReportItem,
} from './postingPreview'
import {
  fetchSavedPostings,
  removeSavedPosting,
  type SavedPosting,
  type SaveOutcome,
} from './savedPostings'
import { unseenSaveAccount } from './unseenSave'

// `userId` is the account the entries belong to; removals and reports are sent as that account.
type SavedState =
  { status: 'loading' | 'failed' } | { status: 'loaded'; userId: string; entries: SavedPosting[] }

const route = useRoute()
const router = useRouter()
const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const icons = useTemplateRef<HTMLSpanElement>('icons')
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const preview = useTemplateRef<HTMLDivElement>('preview')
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
  if (count === 0)
    return 'You haven’t saved any postings yet. Save them from their preview on the map.'
  return `${count} saved ${count === 1 ? 'posting' : 'postings'}, newest saved first.`
})

const selectedEntry = computed(() => {
  const current = state.value
  if (current.status !== 'loaded') return undefined
  const entry = current.entries.find(({ id }) => id === selectedId.value)
  return entry?.status === 'listed' ? entry : undefined
})

function icon(name: IconName) {
  return icons.value?.querySelector(`[data-icon="${name}"]`)?.cloneNode(true) ?? ''
}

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

// Shown after rendering, so the dialog already has its accessible name, and only if the selection
// survived it, which an account change would have cleared.
async function openPosting(userId: string, postingId: string, target: HTMLElement | undefined) {
  if (!dialog.value || !preview.value) return
  notice.value = ''
  selectedId.value = postingId
  await nextTick()
  const shown = selectedEntry.value
  if (shown?.id !== postingId || !dialog.value || !preview.value || dialog.value.open) return
  opener = target
  const report = shown.own ? undefined : reportItem(userId, shown.id)
  preview.value.replaceChildren(postingPreview(shown.posting, icon, { report }))
  dialog.value.showModal()
}

function closeDialog() {
  dialog.value?.close()
}

// Also after Escape. Focus returns to the card, or to the heading if the card is gone.
function dialogClosed() {
  selectedId.value = undefined
  preview.value?.replaceChildren()
  const target = opener?.isConnected ? opener : heading.value
  opener = undefined
  target?.focus()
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
  // Focus on the card would be lost with it; an open dialog closes and moves focus itself.
  const hadFocus = Boolean(document.activeElement?.closest(`[data-saved="${entry.id}"]`))
  state.value = { ...current, entries: current.entries.filter(({ id }) => id !== entry.id) }
  notice.value =
    entry.status === 'listed'
      ? `Removed “${previewTitle(entry.posting)}” from your Saved items.`
      : 'Removed the posting that’s no longer available from your Saved items.'
  if (hadFocus) heading.value?.focus()
}

// Closes the dialog once its posting is removed, is no longer listed, or the list is reloaded. After
// rendering, so the dialog's close handler finds out whether its card still exists.
watch(
  selectedEntry,
  (entry) => {
    if (entry || selectedId.value === undefined) return
    selectedId.value = undefined
    closeDialog()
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
    closeDialog()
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
    <div class="page">
      <h1 ref="heading" class="page-title" tabindex="-1">Saved items</h1>
      <div class="saved-status">
        <p class="hint" role="status">{{ statusMessage }}</p>
        <p class="notice" role="status">{{ notice }}</p>
      </div>

      <div v-if="state.status === 'failed'" class="saved-error">
        <p class="field-error" role="alert">
          Your saved items couldn’t be loaded. Check your connection and try again.
        </p>
        <button class="button" type="button" @click="retry">
          <RotateCwIcon :size="18" aria-hidden="true" />
          Try again
        </button>
      </div>

      <RouterLink
        v-else-if="state.status === 'loaded' && state.entries.length === 0"
        class="button button-primary"
        :to="{ name: 'explore' }"
      >
        <MapIcon :size="18" aria-hidden="true" />
        Explore free items
      </RouterLink>

      <ol v-else-if="state.status === 'loaded'" class="saved-list">
        <!-- While its dialog is open, the dialog shows the removal error instead. -->
        <SavedPostingCard
          v-for="entry in state.entries"
          :key="entry.id"
          :entry="entry"
          :removing="isRemoving(state.userId, entry.id)"
          :removal-error="selectedId === entry.id ? undefined : removalErrors.get(entry.id)"
          @open="openPosting(state.userId, entry.id, $event)"
          @remove="remove(state.userId, entry)"
        />
      </ol>
    </div>

    <!-- Cloned into the preview, which postingPreview.ts builds outside Vue's rendering. -->
    <span ref="icons" hidden>
      <ClockIcon data-icon="age" :size="14" aria-hidden="true" />
      <SignpostIcon data-icon="address" :size="14" aria-hidden="true" />
      <UserIcon data-icon="poster" :size="14" aria-hidden="true" />
      <ExternalLinkIcon data-icon="external" :size="16" aria-hidden="true" />
    </span>

    <dialog
      ref="dialog"
      class="saved-dialog"
      :aria-label="selectedEntry ? previewTitle(selectedEntry.posting) : undefined"
      @close="dialogClosed"
    >
      <div class="saved-dialog-bar">
        <button class="button" type="button" autofocus @click="closeDialog">
          <XIcon :size="18" aria-hidden="true" />
          Close
        </button>
      </div>
      <div ref="preview"></div>
      <template v-if="selectedEntry && state.status === 'loaded'">
        <button
          class="button saved-dialog-remove"
          type="button"
          :aria-disabled="isRemoving(state.userId, selectedEntry.id)"
          @click="remove(state.userId, selectedEntry)"
        >
          <BookmarkXIcon :size="18" aria-hidden="true" />
          {{ isRemoving(state.userId, selectedEntry.id) ? 'Removing…' : 'Remove from Saved items' }}
        </button>
        <p v-if="removalErrors.has(selectedEntry.id)" class="field-error" role="alert">
          {{ removalErrors.get(selectedEntry.id) }}
        </p>
      </template>
    </dialog>
  </DashboardLayout>
</template>

<style scoped>
.saved-status {
  margin-bottom: 0.75rem;
}

.notice {
  margin: 0;
  font-weight: 600;
}

.saved-error {
  display: grid;
  gap: 0.5rem;
  justify-items: start;
}

.saved-error .field-error {
  margin: 0;
}

.saved-list {
  display: grid;
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.button[aria-disabled='true'] {
  cursor: progress;
}

.saved-dialog {
  width: min(26rem, calc(100% - 2rem));
  max-height: calc(100dvh - 2rem);
  padding: 1rem 1.25rem 1.25rem;
  color: var(--color-ink);
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: 0.75rem;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
}

.saved-dialog::backdrop {
  background: rgb(0 0 0 / 0.4);
}

.saved-dialog-bar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 0.5rem;
}

.saved-dialog-remove {
  width: 100%;
  margin-top: 0.5rem;
}
</style>
