<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { MapPinIcon, PencilIcon, Trash2Icon, UserIcon } from '@lucide/vue'
import { trackChange } from '@/accountChanges'
import { itemCountText } from '@/features/discovery/postingText'
import OwnPostingItem from './OwnPostingItem.vue'
import PhotoPreview from './PhotoPreview.vue'
import {
  displayStatus,
  withdrawPosting,
  type OwnPosting,
  type OwnPostingItem as Item,
} from './ownPostings'

const props = defineProps<{
  // The account the posting belongs to, which every change is sent as.
  userId: string
  posting: OwnPosting
}>()

const emit = defineEmits<{
  // Applied to the newest data of the posting, so a saved change never restores older values.
  updated: [update: (posting: OwnPosting) => OwnPosting]
  withdrawn: [photosRemoved: boolean]
  // Whether a change to this posting is being saved. Ends before its outcome is emitted.
  saving: [active: boolean]
  // A change whose outcome isn't known; the postings must be read again.
  unconfirmed: []
}>()

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

const withdrawButton = useTemplateRef<HTMLButtonElement>('withdrawButton')
const keepButton = useTemplateRef<HTMLButtonElement>('keepButton')

const savedMessage = ref('')

const confirmingWithdrawal = ref(false)
const withdrawing = ref(false)
// One change to this posting at a time: marking taken, dismissing a report or the withdrawal. Other postings have their own cards, so they stay usable.
const mutating = ref(false)

const elementId = (part: string) => `posting-${props.posting.id}-${part}`

const statuses = computed(() => props.posting.items.map(displayStatus))
const takenCount = computed(() => statuses.value.filter((status) => status === 'taken').length)
const allTaken = computed(() => takenCount.value === props.posting.items.length)
const tally = computed(() =>
  [
    { status: 'available', label: 'on the map' },
    { status: 'reported', label: 'reported collected' },
    { status: 'taken', label: 'taken' },
  ]
    .map((entry) => ({
      ...entry,
      count: statuses.value.filter((status) => status === entry.status).length,
    }))
    .filter(({ count }) => count > 0),
)

function updateItem(itemId: string, changes: Partial<Item>) {
  emit('updated', (posting) => ({
    ...posting,
    items: posting.items.map((item) => (item.id === itemId ? { ...item, ...changes } : item)),
  }))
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

function setSaving(active: boolean) {
  mutating.value = active
  emit('saving', active)
}

async function withdraw() {
  if (mutating.value) return
  setSaving(true)
  withdrawing.value = true
  const result = await trackChange(
    props.userId,
    'postings',
    withdrawPosting(props.userId, props.posting),
  )
  withdrawing.value = false
  setSaving(false)
  if (result.status === 'withdrawn') emit('withdrawn', result.photosRemoved)
  else emit('unconfirmed')
}
</script>

<template>
  <article
    :class="['posting', { completed: allTaken }]"
    :aria-labelledby="`${elementId('title')} ${elementId('date')}`"
  >
    <div class="summary">
      <p :id="elementId('date')" class="date">Posted {{ dateFormat.format(posting.createdAt) }}</p>
      <h3 :id="elementId('title')" class="count" tabindex="-1">{{ itemCountText(posting) }}</h3>
      <ul class="tally">
        <li v-for="entry in tally" :key="entry.status">
          <span :class="['status-mark', entry.status]"></span>
          {{ entry.count }} {{ entry.label }}
        </li>
      </ul>
      <p v-if="allTaken" class="completed-note">This posting no longer appears on the map.</p>
      <PhotoPreview
        v-if="posting.groupPhotoUrl"
        class="posting-photo"
        :photo="posting.groupPhotoUrl"
        alt="Your photo of all items"
      />
    </div>

    <ol class="items">
      <OwnPostingItem
        v-for="item in posting.items"
        :key="item.id"
        :user-id="userId"
        :item="item"
        :locked="mutating"
        @saving="setSaving"
        @taken="showTaken(item)"
        @dismissed="showDismissed(item)"
        @unconfirmed="emit('unconfirmed')"
      />
    </ol>

    <div class="manage">
      <div class="details">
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
          Withdraw this posting permanently? It disappears from the map, and its items and photos
          are deleted. This can’t be undone.
        </p>
        <p v-if="mutating && !withdrawing" class="hint">
          A change to this posting is being saved. You can withdraw it when that’s done.
        </p>
        <div class="actions">
          <button class="button danger" type="button" :aria-disabled="mutating" @click="withdraw">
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
      <div v-else class="posting-actions">
        <RouterLink
          class="button"
          :to="{ name: 'edit-posting', params: { postingId: posting.id } }"
        >
          <PencilIcon :size="16" aria-hidden="true" />
          Edit posting
        </RouterLink>
        <button ref="withdrawButton" class="button danger" type="button" @click="askToWithdraw">
          <Trash2Icon :size="16" aria-hidden="true" />
          Withdraw posting
        </button>
      </div>
    </div>
  </article>
</template>

<style scoped>
.posting {
  display: grid;
  grid-template-rows: auto 1fr;
  grid-template-columns: 19rem minmax(0, 1fr);
  padding: 0.375rem;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-container);
}

.summary {
  display: grid;
  gap: 0.75rem;
  align-content: start;
  justify-items: start;
  padding: 0.75rem;
  background: var(--color-accent-light);
  border-radius: var(--radius-tile);
  transition: background-color var(--transition);
}

.completed .summary {
  background: var(--color-subtle);
}

.date {
  margin: 0;
  padding: 0.25rem 0.75rem;
  font-size: 0.8125rem;
  font-weight: 600;
  background: var(--color-surface);
  border-radius: var(--radius-pill);
}

.count {
  margin: 0.5rem 0 0;
  font-size: 1.625rem;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.03em;
}

/* Shown when a collection report's link leads here. */
.count:focus-visible {
  outline: var(--focus-ring);
}

.tally {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  margin: 0;
  padding: 0;
  font-size: 0.875rem;
  list-style: none;
}

.tally li {
  display: flex;
  gap: 0.375rem;
  align-items: center;
}

.completed-note {
  margin: 0;
  font-size: 0.875rem;
}

/* A fixed shape, so the card has its final size before the photo loads. */
.posting-photo {
  width: 100%;
  max-height: none;
  aspect-ratio: 4 / 3;
  background: var(--color-surface);
  border-radius: 0.75rem;
}

.items {
  grid-row: 1 / 3;
  grid-column: 2;
  margin: 0;
  padding: 0 1rem 0 1.375rem;
  list-style: none;
}

.manage {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
  padding: 1rem 0.75rem 0.75rem;
}

.details {
  display: grid;
  gap: 0.5rem;
}

/* At the bottom of the column, however long the item list beside it is. */
.posting-actions,
.withdrawal {
  margin-top: auto;
}

.posting-actions {
  display: grid;
  gap: 0.5rem;
}

.manage .button {
  padding-inline: 1rem;
  font-size: 0.875rem;
}

.fact {
  display: flex;
  gap: 0.5rem;
  align-items: flex-start;
  margin: 0;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}

/* Aligns the icon with the first line of text. */
.fact svg {
  flex-shrink: 0;
  margin-top: 0.1875rem;
}

.withdrawal {
  padding: 0.875rem;
  border: 1px solid var(--color-error);
  border-radius: var(--radius-control);
}

.withdraw-question {
  margin: 0;
  font-weight: 600;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.75rem;
}

@media (width < 64rem) {
  .posting {
    grid-template-rows: none;
    grid-template-columns: minmax(0, 1fr);
  }

  .items {
    grid-row: auto;
    grid-column: auto;
    padding: 0 0.75rem;
  }

  .manage {
    margin-inline: 0.75rem;
    padding: 1rem 0 0.75rem;
    border-top: 1px solid var(--color-line);
  }

  .posting-actions {
    display: flex;
    flex-wrap: wrap;
  }

  .posting-photo {
    max-height: 18rem;
  }
}
</style>
