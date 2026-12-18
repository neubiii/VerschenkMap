<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { DISPLAY_NAME_MAX_LENGTH, fetchDisplayName } from '@/features/auth/profile'
import type { AddressMatch } from './geocoding'
import PickupAddressField from './PickupAddressField.vue'
import { savePostingDetails, type OwnPosting } from './ownPostings'

const props = defineProps<{
  // The account the posting belongs to, which every change is sent as.
  userId: string
  posting: OwnPosting
  // Another change to the same posting is being saved.
  locked: boolean
}>()

const emit = defineEmits<{
  saving: [active: boolean]
  saved: [changes: Pick<OwnPosting, 'pickupAddress' | 'showDisplayName'>, movedPin: boolean]
  unconfirmed: []
  cancel: []
}>()

type ProfileState =
  { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; displayName: string | null }

const addressField = useTemplateRef<InstanceType<typeof PickupAddressField>>('addressField')

const saving = ref(false)
const pickupAddress = ref(props.posting.pickupAddress ?? '')
// The suggestion whose location is saved with the details. Only choosing a suggestion sets it and
// typing clears it, so the pin never moves to an address other than the one in the field.
const newLocation = ref<AddressMatch>()
const showDisplayName = ref(props.posting.showDisplayName)
const newDisplayName = ref('')
const triedSave = ref(false)
const saveError = ref('')
const profile = ref<ProfileState>({ status: 'loading' })
let profileRequest: object | undefined

const elementId = (part: string) => `posting-${props.posting.id}-${part}`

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

function chooseSuggestion(match: AddressMatch) {
  pickupAddress.value = match.address
  newLocation.value = match
}

// Back to the saved address and pin. The button disappears, so focus returns to the address.
function keepPin() {
  if (saving.value) return
  pickupAddress.value = props.posting.pickupAddress ?? ''
  newLocation.value = undefined
  addressField.value?.focus()
}

async function save() {
  if (saving.value || props.locked) return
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
  emit('saving', true)
  const movedPin = newLocation.value !== undefined
  const result = await savePostingDetails(props.userId, props.posting.id, {
    pickupAddress: pickupAddress.value,
    showDisplayName: showDisplayName.value,
    location: newLocation.value?.location,
    newDisplayName: needsDisplayName.value ? newDisplayName.value.trim() : undefined,
  })
  saving.value = false
  emit('saving', false)
  if (result.status === 'unconfirmed') {
    emit('unconfirmed')
    return
  }
  if (result.status === 'failed') {
    saveError.value = result.message
    // The account may have a display name now, or no longer; show which.
    void loadProfile()
    return
  }
  emit('saved', result.value, movedPin)
}

onMounted(() => {
  void loadProfile()
  addressField.value?.focus()
})
</script>

<template>
  <form class="details-form" @submit.prevent="save">
    <PickupAddressField
      ref="addressField"
      v-model="pickupAddress"
      :has-map="false"
      :readonly="saving"
      @edit="newLocation = undefined"
      @choose="chooseSuggestion"
    />

    <div class="location-note">
      <p role="status">
        <template v-if="newLocation">
          Saving also moves the pickup pin to “{{ newLocation.address }}”.
          <template v-if="newLocation.approximate">
            This address is only approximate, such as a street or town, so the pin would mark that
            area rather than the exact spot. Choose an address with a house number, or keep the pin
            where it is.
          </template>
        </template>
        <template v-else>
          Saving changes only the address text. The pickup pin stays where it is.
        </template>
      </p>
      <button
        v-if="newLocation"
        class="button"
        type="button"
        :aria-disabled="saving"
        @click="keepPin"
      >
        Keep the pin where it is
      </button>
    </div>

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
        <button :id="elementId('profile-retry')" class="button" type="button" @click="loadProfile">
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
    <p v-if="locked && !saving" class="hint">
      Another change to this posting is being saved. Save this one when it’s done.
    </p>

    <div class="actions">
      <!-- aria-disabled rather than disabled, so the button keeps focus while the request runs. -->
      <button class="button button-primary" type="submit" :aria-disabled="saving || locked">
        {{ saving ? 'Saving…' : 'Save' }}
      </button>
      <button
        class="button"
        type="button"
        :aria-disabled="saving"
        @click="saving || emit('cancel')"
      >
        Cancel
      </button>
    </div>
  </form>
</template>

<style scoped>
.details-form {
  display: grid;
  padding-top: 0.75rem;
  border-top: 1px solid var(--color-line);
}

.details-form > :deep(.field-label:first-child) {
  margin-top: 0;
}

.location-note {
  display: grid;
  gap: 0.5rem;
  justify-items: start;
  margin-top: 0.75rem;
  padding: 0.75rem;
  background: var(--color-sidebar);
  border-radius: 0.5rem;
}

.location-note p {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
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

.button[aria-disabled='true'] {
  cursor: progress;
}
</style>
