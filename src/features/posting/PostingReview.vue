<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { LatLngLiteral } from 'leaflet'
import { ArrowLeftIcon, PencilIcon } from '@lucide/vue'
import { DISPLAY_NAME_MAX_LENGTH, fetchDisplayName } from '@/features/auth/profile'
import { useAuthStore } from '@/features/auth/authStore'
import TabList from '@/components/TabList.vue'
import PhotoPreview from './PhotoPreview.vue'
import { formatCoordinates, type PhotoApproach } from './postingDraft'

const props = defineProps<{
  // Undefined for a published posting without photos.
  approach?: PhotoApproach
  items: ReviewItem[]
  groupPhoto?: File | string
  pickupLocation: LatLngLiteral
  pickupAddress: string
  showIdentity: boolean
  // Published photos can't be changed.
  photosReadonly?: boolean
  // Sending is under way.
  busy: boolean
  // The posting can't be edited now.
  locked: boolean
  // Completes "when you …".
  submitVerb: 'publish' | 'save'
}>()

const emit = defineEmits<{
  edit: []
  editLocation: []
  back: []
  // With a name only when the account has no profile yet.
  submit: [newDisplayName?: string]
}>()

defineSlots<{
  // Beside the back button.
  exit?: () => unknown
  // The button that sends the posting. `submit` checks the display name first.
  action: (props: { submit: () => void; nameReady: boolean }) => unknown
  // The outcome, below the buttons.
  default?: () => unknown
}>()

type ReviewItem = {
  id: string | number
  title: string
  description: string
  photo?: File | string
  taken?: boolean
}

type ProfileState =
  { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; displayName: string | null }

const { currentUser } = storeToRefs(useAuthStore())

const profile = ref<ProfileState>({ status: 'loading' })
const newDisplayName = ref('')
// The name field is flagged only after trying to send, not while the user is still typing.
const triedSubmit = ref(false)
let profileRequest: object | undefined

type ReviewTab = 'information' | 'items' | 'photo'

const tab = ref<ReviewTab>('information')
const tabs = computed(() => [
  { id: 'information' as const, label: 'Information' },
  { id: 'items' as const, label: 'Items' },
  ...(props.approach === 'group' ? [{ id: 'photo' as const, label: 'Group photo' }] : []),
])
const itemCount = computed(
  () => `${props.items.length} ${props.items.length === 1 ? 'item' : 'items'}`,
)

// Also after a failed load, when `submit` leads to loading the name again.
const nameReady = computed(() => !props.showIdentity || profile.value.status !== 'loading')
const needsDisplayName = computed(
  () =>
    props.showIdentity && profile.value.status === 'loaded' && profile.value.displayName === null,
)
const displayNameError = computed(() =>
  triedSubmit.value && needsDisplayName.value && !newDisplayName.value.trim()
    ? 'Enter the name viewers should see, or edit your choice to remain anonymous.'
    : '',
)

// What stops sending, repeated beside the button while its tab isn't open.
const nameProblem = computed(() =>
  props.showIdentity && currentUser.value && profile.value.status === 'failed'
    ? 'Your display name couldn’t be loaded.'
    : displayNameError.value,
)

async function openNameField() {
  tab.value = 'information'
  await nextTick()
  const id = profile.value.status === 'failed' ? 'profile-retry' : 'display-name'
  document.getElementById(id)?.focus()
}

async function loadProfile() {
  const request = {}
  profileRequest = request
  profile.value = { status: 'loading' }
  const userId = currentUser.value?.id
  if (!userId || !props.showIdentity) return
  try {
    const displayName = await fetchDisplayName(userId)
    if (request === profileRequest) profile.value = { status: 'loaded', displayName }
  } catch {
    if (request === profileRequest) profile.value = { status: 'failed' }
  }
}

// Also when another account signs in, for example in another tab.
watch(() => currentUser.value?.id, loadProfile, { immediate: true })

// The profile may exist now, created by the attempt that didn't finish or elsewhere. Loading it
// shows its name instead of the field, so the next attempt doesn't try to create it again.
watch(
  () => props.busy,
  (busy) => {
    if (!busy && needsDisplayName.value) loadProfile()
  },
)

function submit() {
  if (!props.showIdentity) {
    emit('submit')
    return
  }
  if (profile.value.status === 'failed') void openNameField()
  if (profile.value.status !== 'loaded') return
  if (profile.value.displayName !== null) {
    emit('submit')
    return
  }
  triedSubmit.value = true
  if (displayNameError.value) {
    void openNameField()
    return
  }
  emit('submit', newDisplayName.value.trim())
}
</script>

<template>
  <div class="review">
    <!-- Below the steps in the page header. Deferred, as the header can mount together with this. -->
    <Teleport defer to=".page-bar">
      <TabList v-model="tab" :tabs="tabs" label="Review your posting" name="review" />
    </Teleport>

    <div
      id="review-panel"
      :key="tab"
      class="appear"
      role="tabpanel"
      :aria-labelledby="`review-tab-${tab}`"
    >
      <div v-if="tab === 'information'" class="information">
        <section class="panel" aria-labelledby="review-location-heading">
          <div class="review-head">
            <h2 id="review-location-heading" class="panel-title">Pickup location</h2>
            <button
              class="button"
              type="button"
              :aria-disabled="locked"
              @click="locked || emit('editLocation')"
            >
              <PencilIcon :size="16" aria-hidden="true" />
              Edit<span class="visually-hidden"> pickup location</span>
            </button>
          </div>
          <p v-if="pickupAddress.trim()" class="review-address">{{ pickupAddress.trim() }}</p>
          <p v-else class="review-address review-address-missing">
            No address added. Finders will see the pickup spot as a pin on the map.
          </p>
          <p class="hint">
            The pin marks the exact spot ({{ formatCoordinates(pickupLocation) }}). The pickup
            location and address will be visible to anyone viewing your posting.
          </p>
        </section>

        <section class="panel" aria-labelledby="review-identity-heading">
          <div class="review-head">
            <h2 id="review-identity-heading" class="panel-title">Your name</h2>
            <button
              class="button"
              type="button"
              :aria-disabled="locked"
              @click="locked || emit('editLocation')"
            >
              <PencilIcon :size="16" aria-hidden="true" />
              Edit<span class="visually-hidden"> whether your name is shown</span>
            </button>
          </div>
          <p class="review-identity">
            {{
              showIdentity
                ? 'Shown: viewers will see your display name.'
                : 'Anonymous: viewers won’t see who posted these items.'
            }}
          </p>

          <template v-if="showIdentity && currentUser">
            <p v-if="profile.status === 'loading'" class="hint">Loading your display name…</p>
            <p v-else-if="profile.status === 'failed'" class="field-error profile-error">
              Your display name couldn’t be loaded.
              <button id="profile-retry" class="button" type="button" @click="loadProfile">
                Load it again
              </button>
            </p>
            <p v-else-if="profile.displayName !== null" class="review-identity">
              Your profile’s name: <strong class="display-name">{{ profile.displayName }}</strong>
            </p>
            <template v-else>
              <label class="field-label" for="display-name">Display name</label>
              <input
                id="display-name"
                v-model="newDisplayName"
                class="field-input"
                type="text"
                autocomplete="nickname"
                :maxlength="DISPLAY_NAME_MAX_LENGTH"
                :readonly="locked"
                :aria-invalid="!!displayNameError"
                :aria-describedby="
                  displayNameError ? 'display-name-hint display-name-error' : 'display-name-hint'
                "
              />
              <p id="display-name-hint" class="hint">
                Saved to your profile when you {{ submitVerb }}, and shown on every posting where
                you choose to show your name. Your email address is never shown.
              </p>
              <p v-if="displayNameError" id="display-name-error" class="field-error">
                {{ displayNameError }}
              </p>
            </template>
          </template>
        </section>
      </div>

      <section v-else-if="tab === 'items'" aria-labelledby="review-items-heading">
        <div class="review-head">
          <h2 id="review-items-heading" class="panel-title">{{ itemCount }}</h2>
          <button
            class="button"
            type="button"
            :aria-disabled="locked"
            @click="locked || emit('edit')"
          >
            <PencilIcon :size="16" aria-hidden="true" />
            Edit<span class="visually-hidden"> items</span>
          </button>
        </div>
        <ol class="item-grid review-items">
          <li v-for="(item, index) in items" :key="item.id" class="item-card">
            <!-- In the group approach every item is in the group photo. -->
            <PhotoPreview
              v-if="approach === 'individual'"
              class="review-photo"
              :photo="item.photo"
              :alt="`Your photo of ${item.title.trim()}`"
            />
            <span
              :class="['item-tag', { 'on-photo': approach === 'individual' }]"
              aria-hidden="true"
              >Item {{ index + 1 }}</span
            >
            <div class="review-item-text">
              <h3 class="review-item-title">{{ item.title.trim() }}</h3>
              <p v-if="item.description.trim()" class="review-item-description">
                {{ item.description.trim() }}
              </p>
              <p v-else class="hint">No description</p>
              <p v-if="item.taken" class="hint">Taken, so it stays as it is.</p>
            </div>
          </li>
        </ol>
      </section>

      <section v-else class="panel" aria-labelledby="review-photo-heading">
        <div class="review-head">
          <h2 id="review-photo-heading" class="panel-title">
            {{ groupPhoto ? `${itemCount} in this photo` : 'No group photo added' }}
          </h2>
          <button
            v-if="!photosReadonly"
            class="button"
            type="button"
            :aria-disabled="locked"
            @click="locked || emit('edit')"
          >
            <PencilIcon :size="16" aria-hidden="true" />
            Edit<span class="visually-hidden"> group photo</span>
          </button>
        </div>
        <PhotoPreview
          v-if="groupPhoto"
          class="review-group-photo"
          :photo="groupPhoto"
          alt="Your photo of all items"
        />
        <p v-else class="hint">You can publish without one, or add it in the Items step.</p>
      </section>
    </div>

    <div class="end">
      <div class="step-actions">
        <button
          class="button"
          type="button"
          :aria-disabled="locked"
          @click="locked || emit('back')"
        >
          <ArrowLeftIcon :size="18" aria-hidden="true" />
          Back<span class="visually-hidden"> to pickup</span>
        </button>
        <slot name="exit"></slot>
        <slot name="action" :submit="submit" :name-ready="nameReady"></slot>
      </div>

      <p v-if="nameProblem && tab !== 'information'" class="field-error name-problem" role="alert">
        {{ nameProblem }}
        <button class="button" type="button" @click="openNameField">Open Information</button>
      </p>
      <slot></slot>
    </div>
  </div>
</template>

<style scoped>
.information {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(20rem, 100%), 1fr));
  gap: 1rem;
}

.review-head {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
}

.review-head .panel-title {
  margin: 0;
}

.review-head .button {
  padding-inline: 1rem;
  font-size: 0.875rem;
}

.review-items {
  margin: 0;
  padding: 0;
  list-style: none;
}

.review-photo {
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: var(--radius-tile);
}

.review-group-photo {
  max-height: min(32rem, 60dvh);
}

.review-item-text {
  min-width: 0;
  padding: 0.5rem 0.375rem 0.375rem;
}

.review-item-title {
  margin: 0;
  font-size: 1rem;
  overflow-wrap: anywhere;
}

/* Keeps the line breaks the poster typed. */
.review-item-description {
  margin: 0.125rem 0 0;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.review-address {
  margin: 0.25rem 0 0.5rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.review-address-missing {
  font-weight: 400;
}

.review-identity {
  margin: 0;
}

.review-identity ~ .field-label {
  display: block;
  margin-top: 0.75rem;
}

.display-name {
  overflow-wrap: anywhere;
}

.profile-error .button,
.name-problem .button {
  margin-left: 0.5rem;
  font-size: 0.875rem;
}

.end {
  display: grid;
  gap: 0.5rem;
  margin-top: 1rem;
}

.button[aria-disabled='true'] {
  cursor: not-allowed;
}
</style>
