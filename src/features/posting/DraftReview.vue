<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute } from 'vue-router'
import type { LatLngLiteral } from 'leaflet'
import { ArrowLeftIcon, LogInIcon, PencilIcon, SendIcon } from '@lucide/vue'
import { DISPLAY_NAME_MAX_LENGTH, fetchDisplayName } from '@/features/auth/profile'
import { useAuthStore } from '@/features/auth/authStore'
import TabList from '@/components/TabList.vue'
import { supabase } from '@/supabase'
import PhotoPreview from './PhotoPreview.vue'
import { formatCoordinates, type DraftItem, type PhotoApproach } from './postingDraft'
import type { PublishState } from './publishing'

const props = defineProps<{
  approach: PhotoApproach
  items: DraftItem[]
  groupPhoto?: File
  pickupLocation: LatLngLiteral
  pickupAddress: string
  showIdentity: boolean
  publishState: PublishState
}>()

const emit = defineEmits<{
  edit: []
  editLocation: []
  // With a name only when the account has no profile yet.
  publish: [newDisplayName?: string]
  retry: []
  stopTrying: []
}>()

type ProfileState =
  { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; displayName: string | null }

const route = useRoute()
const { currentUser } = storeToRefs(useAuthStore())

const profile = ref<ProfileState>({ status: 'loading' })
const newDisplayName = ref('')
// The name field is flagged only after trying to publish, not while the user is still typing.
const triedPublish = ref(false)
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

const busy = computed(() => props.publishState.status === 'busy')
const pending = computed(() => props.publishState.status === 'pending')
// A pending attempt is retried with the draft as it was sent, so edits would be lost.
const locked = computed(() => busy.value || pending.value)
const profileReady = computed(() => !props.showIdentity || profile.value.status === 'loaded')
const needsDisplayName = computed(
  () =>
    props.showIdentity && profile.value.status === 'loaded' && profile.value.displayName === null,
)
const displayNameError = computed(() =>
  triedPublish.value && needsDisplayName.value && !newDisplayName.value.trim()
    ? 'Enter the name viewers should see, or edit your choice to remain anonymous.'
    : '',
)

// What stops publishing, repeated beside the publish button while its tab isn't open.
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
// shows its name instead of the field, so the next publish doesn't try to create it again.
watch(
  () => props.publishState.status,
  (status) => {
    if ((status === 'failed' || status === 'pending') && needsDisplayName.value) loadProfile()
  },
)

function publish() {
  if (busy.value) return
  if (pending.value) {
    emit('retry')
    return
  }
  if (!props.showIdentity) {
    emit('publish')
    return
  }
  if (profile.value.status === 'failed') void openNameField()
  if (profile.value.status !== 'loaded') return
  if (profile.value.displayName !== null) {
    emit('publish')
    return
  }
  triedPublish.value = true
  if (displayNameError.value) {
    void openNameField()
    return
  }
  emit('publish', newDisplayName.value.trim())
}
</script>

<template>
  <div class="review">
    <TabList v-model="tab" :tabs="tabs" label="Review your posting" name="review" />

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
            The pin marks the exact spot ({{ formatCoordinates(pickupLocation) }}). The address
            isn’t checked against it.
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
                Saved to your profile when you publish, and shown on every posting where you choose
                to show your name. Your email address is never shown.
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
            <template v-if="approach === 'individual'">
              <PhotoPreview
                v-if="item.photo"
                class="review-photo"
                :file="item.photo"
                :alt="`Your photo of ${item.title.trim()}`"
              />
              <p v-else class="review-photo no-photo">No photo</p>
            </template>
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
          :file="groupPhoto"
          alt="Your photo of all items"
        />
        <p v-else class="hint">You can publish without one, or add it in the Items step.</p>
      </section>
    </div>

    <div class="publish">
      <div class="step-actions">
        <button
          class="button"
          type="button"
          :aria-disabled="locked"
          @click="locked || emit('editLocation')"
        >
          <ArrowLeftIcon :size="18" aria-hidden="true" />
          Back<span class="visually-hidden"> to pickup location</span>
        </button>
        <p v-if="!supabase" class="hint">
          Publishing isn’t available: this copy of VerschenkMap isn’t connected to a Supabase
          project.
        </p>
        <RouterLink
          v-else-if="!currentUser"
          class="button button-primary"
          :to="{ name: 'sign-in', query: { redirect: route.path } }"
        >
          <LogInIcon :size="18" aria-hidden="true" />
          Sign in to publish
        </RouterLink>
        <!-- One button for publishing and trying again, so it keeps focus when its action changes.
        aria-disabled rather than disabled, for the same reason while a request runs. -->
        <button
          v-else
          class="button button-primary"
          type="button"
          :aria-disabled="busy || (!pending && !profileReady)"
          @click="publish"
        >
          <SendIcon :size="18" aria-hidden="true" />
          {{ busy ? 'Publishing…' : pending ? 'Try again' : 'Publish' }}
        </button>
      </div>

      <p v-if="nameProblem && tab !== 'information'" class="field-error name-problem" role="alert">
        {{ nameProblem }}
        <button class="button" type="button" @click="openNameField">Open Information</button>
      </p>
      <p v-if="supabase && !currentUser" class="hint">
        Publishing needs an account. Your draft and photos stay here while you sign in or create
        one.
      </p>
      <p class="publish-status" role="status">
        {{ publishState.status === 'busy' ? publishState.progress : '' }}
      </p>
      <p v-if="publishState.status === 'failed'" class="field-error" role="alert">
        {{ publishState.message }}
      </p>
      <div v-else-if="publishState.status === 'pending'" class="panel pending">
        <p class="field-error" role="alert">{{ publishState.message }}</p>
        <p class="hint">
          It isn’t known whether your posting was published. Trying again sends the same posting,
          which is never published twice, so the draft can’t be edited meanwhile.
        </p>
        <p class="hint">
          You can stop trying and edit the draft instead. What was already sent can’t be called
          back: if it reached the server, your posting may be published, and publishing the draft
          again could post it twice.
        </p>
        <button class="button stop-trying" type="button" @click="emit('stopTrying')">
          Stop trying and edit
        </button>
      </div>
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

.no-photo {
  display: grid;
  place-items: center;
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-muted);
  background: var(--color-subtle);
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

.publish {
  display: grid;
  gap: 0.5rem;
  margin-top: 1rem;
}

.pending {
  display: grid;
  gap: 0.5rem;
}

.pending > p {
  margin: 0;
}

.stop-trying {
  justify-self: start;
}

.publish-status {
  margin: 0;
  font-weight: 600;
}

.button[aria-disabled='true'] {
  cursor: not-allowed;
}

.step-actions .hint {
  flex: 1 1 16rem;
}
</style>
