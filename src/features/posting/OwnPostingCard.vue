<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { MapPinIcon, PencilIcon, Trash2Icon, UserIcon } from '@lucide/vue'
import OwnPostingItem from './OwnPostingItem.vue'
import PostingDetailsForm from './PostingDetailsForm.vue'
import { withdrawPosting, type OwnPosting, type OwnPostingItem as Item } from './ownPostings'

const props = defineProps<{
  // The account the posting belongs to, which every change is sent as.
  userId: string
  posting: OwnPosting
}>()

const emit = defineEmits<{
  // Applied to the newest data of the posting, so a saved change never restores older values.
  updated: [update: (posting: OwnPosting) => OwnPosting]
  withdrawn: [photosRemoved: boolean]
  // A change whose outcome isn't known; the postings must be read again.
  unconfirmed: []
}>()

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })

const editButton = useTemplateRef<HTMLButtonElement>('editButton')
const withdrawButton = useTemplateRef<HTMLButtonElement>('withdrawButton')
const keepButton = useTemplateRef<HTMLButtonElement>('keepButton')

const savedMessage = ref('')

const editing = ref(false)

const confirmingWithdrawal = ref(false)
const withdrawing = ref(false)
// One change to this posting at a time: an item save, marking taken or dismissing a report, a
// details save or the withdrawal. Other postings have their own cards, so they stay usable.
const mutating = ref(false)

const elementId = (part: string) => `posting-${props.posting.id}-${part}`

const takenCount = computed(
  () => props.posting.items.filter((item) => item.status === 'taken').length,
)
const itemCount = computed(() => {
  const count = props.posting.items.length
  const items = `${count} ${count === 1 ? 'item' : 'items'}`
  return takenCount.value ? `${items}, ${takenCount.value} taken` : items
})

function updateItem(itemId: string, changes: Partial<Item>) {
  emit('updated', (posting) => ({
    ...posting,
    items: posting.items.map((item) => (item.id === itemId ? { ...item, ...changes } : item)),
  }))
}

function saveItemChanges(itemId: string, changes: Pick<Item, 'title' | 'description'>) {
  updateItem(itemId, changes)
  savedMessage.value = `Saved “${changes.title}”.`
}

// nearby_postings leaves out a posting once its last available item is taken.
function showTaken(taken: Item) {
  const last = takenCount.value === props.posting.items.length - 1
  updateItem(taken.id, { status: 'taken' })
  savedMessage.value = last
    ? `“${taken.title}” marked as taken. Everything in this posting is taken, so it no longer appears on the map.`
    : `“${taken.title}” marked as taken.`
}

function showDismissed(item: Item) {
  updateItem(item.id, { report: undefined })
  savedMessage.value = `Report on “${item.title}” dismissed. It’s on the map again.`
}

function startEditing() {
  savedMessage.value = ''
  editing.value = true
}

async function stopEditing() {
  editing.value = false
  await nextTick()
  editButton.value?.focus()
}

function applySavedDetails(
  changes: Pick<OwnPosting, 'pickupAddress' | 'showDisplayName'>,
  movedPin: boolean,
) {
  emit('updated', (posting) => ({ ...posting, ...changes }))
  savedMessage.value = movedPin
    ? 'Pickup location, address and name choice saved.'
    : 'Pickup address and name choice saved.'
  void stopEditing()
}

async function askToWithdraw() {
  savedMessage.value = ''
  confirmingWithdrawal.value = true
  await nextTick()
  keepButton.value?.focus()
}

async function keepPosting() {
  if (withdrawing.value) return
  confirmingWithdrawal.value = false
  await nextTick()
  withdrawButton.value?.focus()
}

// The card is removed after either outcome, so `withdrawing` and `mutating` stay set.
async function withdraw() {
  if (mutating.value) return
  mutating.value = true
  withdrawing.value = true
  const result = await withdrawPosting(props.userId, props.posting)
  if (result.status === 'withdrawn') emit('withdrawn', result.photosRemoved)
  else emit('unconfirmed')
}
</script>

<template>
  <article class="panel posting" :aria-labelledby="elementId('title')">
    <div>
      <h3 :id="elementId('title')" class="posting-title">
        Published {{ dateFormat.format(posting.createdAt) }}
      </h3>
      <p class="hint">{{ itemCount }}</p>
      <p v-if="takenCount === posting.items.length" class="completed">
        Everything in this posting has been taken, so it no longer appears on the map.
      </p>
    </div>

    <img
      v-if="posting.groupPhotoUrl"
      class="posting-photo"
      :src="posting.groupPhotoUrl"
      alt="Your photo of all items"
      loading="lazy"
      decoding="async"
    />

    <ol class="posting-items">
      <OwnPostingItem
        v-for="item in posting.items"
        :key="item.id"
        :user-id="userId"
        :item="item"
        :locked="mutating"
        @saving="mutating = $event"
        @saved="saveItemChanges(item.id, $event)"
        @taken="showTaken(item)"
        @dismissed="showDismissed(item)"
        @unconfirmed="emit('unconfirmed')"
      />
    </ol>

    <PostingDetailsForm
      v-if="editing"
      :user-id="userId"
      :posting="posting"
      :locked="mutating"
      @saving="mutating = $event"
      @saved="applySavedDetails"
      @unconfirmed="emit('unconfirmed')"
      @cancel="stopEditing"
    />

    <div v-else class="details">
      <p class="fact">
        <MapPinIcon :size="16" aria-hidden="true" />
        <span v-if="posting.pickupAddress">Pickup: {{ posting.pickupAddress }}</span>
        <span v-else>No pickup address. Finders see the pickup spot as a pin on the map.</span>
      </p>
      <p class="fact">
        <UserIcon :size="16" aria-hidden="true" />
        {{
          posting.showDisplayName
            ? 'Viewers see your display name.'
            : 'Anonymous: viewers don’t see who posted these items.'
        }}
      </p>
      <button
        ref="editButton"
        class="button"
        type="button"
        :aria-disabled="withdrawing"
        @click="withdrawing || startEditing()"
      >
        <PencilIcon :size="16" aria-hidden="true" />
        Edit pickup location and name
      </button>
    </div>

    <!-- The card itself shows the saved values, so this is only for assistive tech. -->
    <p class="visually-hidden" role="status">{{ savedMessage }}</p>

    <div
      v-if="confirmingWithdrawal"
      class="withdrawal"
      role="group"
      :aria-labelledby="elementId('withdraw-question')"
    >
      <p :id="elementId('withdraw-question')" class="withdraw-question">
        Withdraw this posting permanently? It disappears from the map, and its items and photos are
        deleted. This can’t be undone.
      </p>
      <p v-if="mutating && !withdrawing" class="hint">
        A change to this posting is being saved. You can withdraw it when that’s done.
      </p>
      <div class="actions">
        <button
          class="button button-danger"
          type="button"
          :aria-disabled="mutating"
          @click="withdraw"
        >
          <Trash2Icon :size="16" aria-hidden="true" />
          {{ withdrawing ? 'Withdrawing…' : 'Withdraw permanently' }}
        </button>
        <button
          ref="keepButton"
          class="button"
          type="button"
          :aria-disabled="withdrawing"
          @click="keepPosting"
        >
          Keep posting
        </button>
      </div>
    </div>
    <button
      v-else
      ref="withdrawButton"
      class="button button-danger withdraw"
      type="button"
      @click="askToWithdraw"
    >
      <Trash2Icon :size="16" aria-hidden="true" />
      Withdraw posting
    </button>
  </article>
</template>

<style scoped>
.posting {
  display: grid;
  gap: 0.75rem;
}

.posting-title {
  margin: 0;
  font-size: 1.0625rem;
  line-height: 1.3;
}

.completed {
  margin: 0.25rem 0 0;
  font-weight: 600;
}

/* A fixed shape, so the card has its final size before the photo loads. */
.posting-photo {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  max-height: 18rem;
  object-fit: contain;
  background: var(--color-sidebar);
  border-radius: 0.5rem;
}

.posting-items {
  display: grid;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.details {
  display: grid;
  gap: 0.375rem;
  justify-items: start;
  padding-top: 0.75rem;
  border-top: 1px solid var(--color-line);
}

.fact {
  display: flex;
  gap: 0.375rem;
  align-items: flex-start;
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-muted);
  overflow-wrap: anywhere;
}

/* Aligns the icon with the first line of text. */
.fact svg {
  flex-shrink: 0;
  margin-top: 0.1875rem;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.75rem;
}

.withdrawal {
  padding: 0.75rem;
  border: 1px solid var(--color-error);
  border-radius: 0.5rem;
}

.withdraw-question {
  margin: 0;
  font-weight: 600;
}

.withdrawal .actions {
  margin-top: 0.5rem;
}

.withdraw {
  justify-self: start;
}

.button-danger {
  color: var(--color-error);
  border-color: var(--color-error);
}

.button[aria-disabled='true'] {
  cursor: progress;
}
</style>
