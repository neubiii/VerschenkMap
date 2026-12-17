<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { MapPinIcon, PencilIcon, Trash2Icon, UserIcon } from '@lucide/vue'
import { DISPLAY_NAME_MAX_LENGTH, fetchDisplayName } from '@/features/auth/profile'
import OwnPostingItem from './OwnPostingItem.vue'
import {
  savePostingDetails,
  withdrawPosting,
  type OwnPosting,
  type OwnPostingItem as Item,
} from './ownPostings'
import { ADDRESS_MAX_LENGTH } from './postingDraft'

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

type ProfileState =
  { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; displayName: string | null }

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })

const editButton = useTemplateRef<HTMLButtonElement>('editButton')
const addressInput = useTemplateRef<HTMLInputElement>('addressInput')
const withdrawButton = useTemplateRef<HTMLButtonElement>('withdrawButton')
const keepButton = useTemplateRef<HTMLButtonElement>('keepButton')

const savedMessage = ref('')

const editing = ref(false)
const saving = ref(false)
const pickupAddress = ref('')
const showDisplayName = ref(false)
const newDisplayName = ref('')
const triedSave = ref(false)
const saveError = ref('')
const profile = ref<ProfileState>({ status: 'loading' })
let profileRequest: object | undefined

const confirmingWithdrawal = ref(false)
const withdrawing = ref(false)
// One change to this posting at a time: an item save, a details save or the withdrawal. Other
// postings have their own cards, so they stay usable.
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
const needsDisplayName = computed(
  () =>
    showDisplayName.value &&
    profile.value.status === 'loaded' &&
    profile.value.displayName === null,
)
const displayNameMissing = computed(
  () => triedSave.value && needsDisplayName.value && !newDisplayName.value.trim(),
)

async function loadProfile() {
  const request = {}
  profileRequest = request
  profile.value = { status: 'loading' }
  try {
    const displayName = await fetchDisplayName(props.userId)
    if (request === profileRequest) profile.value = { status: 'loaded', displayName }
  } catch {
    if (request === profileRequest) profile.value = { status: 'failed' }
  }
}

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

async function startEditing() {
  pickupAddress.value = props.posting.pickupAddress ?? ''
  showDisplayName.value = props.posting.showDisplayName
  newDisplayName.value = ''
  triedSave.value = false
  saveError.value = ''
  savedMessage.value = ''
  editing.value = true
  void loadProfile()
  await nextTick()
  addressInput.value?.focus()
}

async function stopEditing() {
  editing.value = false
  await nextTick()
  editButton.value?.focus()
}

async function saveDetails() {
  if (mutating.value) return
  triedSave.value = true
  saveError.value = ''
  if (showDisplayName.value) {
    if (profile.value.status === 'failed')
      document.getElementById(elementId('profile-retry'))?.focus()
    if (profile.value.status !== 'loaded') return
    if (displayNameMissing.value) {
      document.getElementById(elementId('display-name'))?.focus()
      return
    }
  }

  saving.value = true
  mutating.value = true
  const result = await savePostingDetails(props.userId, props.posting.id, {
    pickupAddress: pickupAddress.value,
    showDisplayName: showDisplayName.value,
    newDisplayName: needsDisplayName.value ? newDisplayName.value.trim() : undefined,
  })
  saving.value = false
  mutating.value = false
  if (result.status === 'unconfirmed') {
    emit('unconfirmed')
    return
  }
  if (result.status === 'failed') {
    saveError.value = result.message
    // The account may have a display name now; show it instead of the field.
    void loadProfile()
    return
  }
  const changes = result.value
  emit('updated', (posting) => ({ ...posting, ...changes }))
  savedMessage.value = 'Pickup address and name choice saved.'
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
        @unconfirmed="emit('unconfirmed')"
      />
    </ol>

    <form v-if="editing" class="details" @submit.prevent="saveDetails">
      <label class="field-label" :for="elementId('address')">
        Pickup address <span class="optional">(optional)</span>
      </label>
      <input
        :id="elementId('address')"
        ref="addressInput"
        v-model="pickupAddress"
        class="field-input"
        type="text"
        autocomplete="off"
        :maxlength="ADDRESS_MAX_LENGTH"
        :readonly="saving"
        :aria-describedby="elementId('address-hint')"
      />
      <p :id="elementId('address-hint')" class="hint">
        Shown as written. The pickup spot on the map stays where it is.
      </p>

      <fieldset class="identity">
        <legend class="field-label">Your name</legend>
        <label class="choice">
          <input
            v-model="showDisplayName"
            type="radio"
            :name="elementId('identity')"
            :value="false"
            :disabled="saving"
          />
          <span>
            <span class="choice-label">Stay anonymous</span>
            <span class="hint">Viewers won’t see who posted these items.</span>
          </span>
        </label>
        <label class="choice">
          <input
            v-model="showDisplayName"
            type="radio"
            :name="elementId('identity')"
            :value="true"
            :disabled="saving"
          />
          <span>
            <span class="choice-label">Show my name</span>
            <span class="hint">Viewers will see your display name.</span>
          </span>
        </label>
      </fieldset>

      <template v-if="showDisplayName">
        <p v-if="profile.status === 'loading'" class="hint">Loading your display name…</p>
        <p v-else-if="profile.status === 'failed'" class="field-error profile-error">
          Your display name couldn’t be loaded.
          <button
            :id="elementId('profile-retry')"
            class="button"
            type="button"
            @click="loadProfile"
          >
            Load it again
          </button>
        </p>
        <p v-else-if="profile.displayName !== null" class="profile-name">
          Your profile’s name: <strong>{{ profile.displayName }}</strong>
        </p>
        <template v-else>
          <label class="field-label" :for="elementId('display-name')">Display name</label>
          <input
            :id="elementId('display-name')"
            v-model="newDisplayName"
            class="field-input"
            type="text"
            autocomplete="nickname"
            :maxlength="DISPLAY_NAME_MAX_LENGTH"
            :readonly="saving"
            :aria-invalid="displayNameMissing"
            :aria-describedby="
              displayNameMissing
                ? `${elementId('display-name-hint')} ${elementId('display-name-error')}`
                : elementId('display-name-hint')
            "
          />
          <p :id="elementId('display-name-hint')" class="hint">
            Your account has no display name yet. It’s saved to your profile and shown on every
            posting where you choose to show your name.
          </p>
          <p v-if="displayNameMissing" :id="elementId('display-name-error')" class="field-error">
            Enter the name viewers should see, or choose to stay anonymous.
          </p>
        </template>
      </template>

      <p v-if="saveError" class="field-error" role="alert">{{ saveError }}</p>
      <p v-if="mutating && !saving" class="hint">
        Another change to this posting is being saved. Save this one when it’s done.
      </p>

      <div class="actions">
        <!-- aria-disabled rather than disabled, so the button keeps focus while the request runs. -->
        <button class="button button-primary" type="submit" :aria-disabled="mutating">
          {{ saving ? 'Saving…' : 'Save' }}
        </button>
        <button
          class="button"
          type="button"
          :aria-disabled="saving"
          @click="saving || stopEditing()"
        >
          Cancel
        </button>
      </div>
    </form>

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
        Edit address and name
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

/* A fixed shape, so the card has its final size before the photo loads. */
.completed {
  margin: 0.25rem 0 0;
  font-weight: 600;
}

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

form.details {
  justify-items: stretch;
  gap: 0;
}

form.details > .field-label:first-child {
  margin-top: 0;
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

.identity {
  min-width: 0;
  margin: 0.5rem 0 0;
  padding: 0;
  border: 0;
}

.identity legend {
  padding: 0;
}

.profile-name {
  margin: 0.5rem 0 0;
  overflow-wrap: anywhere;
}

.profile-error .button {
  margin-left: 0.5rem;
  font-size: 0.875rem;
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
