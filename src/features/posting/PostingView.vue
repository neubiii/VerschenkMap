<script lang="ts">
import { ref, shallowRef, watch } from 'vue'
import type { LatLngLiteral } from 'leaflet'
import { currentUser } from '@/features/auth/session'
import { createDraftItem, type DraftItem, type PhotoApproach } from './postingDraft'
import {
  discardUploads,
  publishPosting,
  retryPublishing,
  type PublishOutcome,
  type PublishState,
} from './publishing'

type Step = 'choose' | 'edit' | 'location' | 'review' | 'published'

// Module scope rather than per view, so the draft and its photos survive leaving this page, such
// as to sign in before publishing, and a publish in progress finishes even then. Only in memory:
// reloading the page discards the draft.
const approach = ref<PhotoApproach>()
const items = ref<DraftItem[]>([createDraftItem()])
const groupPhoto = shallowRef<File>()
const showIdentity = ref(false)
const pickupLocation = ref<LatLngLiteral>()
const pickupAddress = ref('')
const filledPickupAddress = ref('')
const step = ref<Step>('choose')
const publishState = ref<PublishState>({ status: 'idle' })
// The account the draft, and any publishing attempt, belongs to. A guest's draft goes to the
// account that signs in, so drafting before signing in works; after that it never silently moves
// on to another account, or back to being a guest's. A draft not started yet has nothing to move,
// so it follows whoever is signed in, or no one.
const draftOwner = ref<string>()

watch(
  () => currentUser.value?.id,
  (userId) => {
    if (!approach.value || (userId && !draftOwner.value)) draftOwner.value = userId
    // The confirmation is only for the account that published.
    if (step.value === 'published') step.value = 'choose'
  },
  { immediate: true },
)

function resetDraft() {
  approach.value = undefined
  items.value = [createDraftItem()]
  groupPhoto.value = undefined
  showIdentity.value = false
  pickupLocation.value = undefined
  pickupAddress.value = filledPickupAddress.value = ''
  publishState.value = { status: 'idle' }
  draftOwner.value = currentUser.value?.id
}

function finishPublishing(outcome: PublishOutcome, publisherId: string) {
  if (outcome.status !== 'published') {
    publishState.value = outcome
    return
  }
  resetDraft()
  step.value = currentUser.value?.id === publisherId ? 'published' : 'choose'
}

async function publish(newDisplayName?: string) {
  const { status } = publishState.value
  if ((status !== 'idle' && status !== 'failed') || !approach.value || !pickupLocation.value) return
  const publisherId = currentUser.value?.id
  if (!publisherId || draftOwner.value !== publisherId) return
  const isGroup = approach.value === 'group'
  const setProgress = (progress: string) => (publishState.value = { status: 'busy', progress })

  setProgress('Publishing your posting…')
  finishPublishing(
    await publishPosting(
      {
        location: pickupLocation.value,
        pickupAddress: pickupAddress.value,
        showDisplayName: showIdentity.value,
        newDisplayName,
        // Photos of the other approach stay in the draft but are never uploaded.
        groupPhoto: isGroup ? groupPhoto.value : undefined,
        items: items.value.map(({ title, description, photo }) => ({
          title,
          description,
          photo: isGroup ? undefined : photo,
        })),
      },
      setProgress,
    ),
    publisherId,
  )
}

async function retryPublish() {
  const state = publishState.value
  if (state.status !== 'pending') return
  publishState.value = { status: 'busy', progress: 'Trying again to publish your posting…' }
  finishPublishing(await retryPublishing(state.attempt), state.attempt.userId)
}

// Stops waiting for the attempt; requests already sent can't be called back.
function stopTrying() {
  if (publishState.value.status !== 'pending') return
  publishState.value = { status: 'idle' }
  step.value = 'edit'
}

function discardDraft() {
  if (publishState.value.status === 'busy') return
  discardUploads()
  resetDraft()
  step.value = 'choose'
}
</script>

<script setup lang="ts">
import { computed, onUnmounted, useTemplateRef } from 'vue'
import { CircleCheckIcon } from '@lucide/vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import DraftReview from './DraftReview.vue'
import PhotoApproachChoice from './PhotoApproachChoice.vue'
import PickupLocationPicker from './PickupLocationPicker.vue'
import PostingForm from './PostingForm.vue'

const STEP_HEADINGS: Record<Step, string> = {
  choose: 'Post free items',
  edit: 'Describe your items',
  location: 'Choose a pickup location',
  review: 'Review and publish',
  published: 'Posting published',
}

const heading = useTemplateRef<HTMLHeadingElement>('heading')

// A guest's draft stays usable while signed out and needs a sign-in to publish. An account's draft
// is hidden from everyone else, signed in or not.
const ownedByOtherAccount = computed(
  () => !!draftOwner.value && currentUser.value?.id !== draftOwner.value,
)

// The focused button disappears with its step, so focus moves to the new heading.
watch(step, () => heading.value?.focus(), { flush: 'post' })

// An error from an earlier attempt may no longer apply once the draft is edited.
watch(step, () => {
  if (publishState.value.status === 'failed') publishState.value = { status: 'idle' }
})

// The success message is shown once; coming back starts a new posting.
onUnmounted(() => {
  if (step.value === 'published') step.value = 'choose'
})

function chooseApproach(next: PhotoApproach) {
  approach.value = next
  step.value = 'edit'
}
</script>

<template>
  <DashboardLayout>
    <div class="page">
      <h1 ref="heading" class="page-title" tabindex="-1">
        {{ ownedByOtherAccount ? 'Draft of another account' : STEP_HEADINGS[step] }}
      </h1>
      <p v-if="step !== 'published' && !ownedByOtherAccount" class="hint draft-hint">
        Your draft stays in this tab while you use VerschenkMap, including while you sign in.
        Reloading or closing the tab discards it.
      </p>

      <section v-if="ownedByOtherAccount" class="panel other-account">
        <p v-if="currentUser" class="other-account-text">
          This draft was started with a different account, so it isn’t used for this one. To
          continue it, sign out and sign in with that account.
        </p>
        <p v-else class="other-account-text">
          This draft belongs to an account that is signed out. To continue it, sign in with that
          account.
        </p>
        <p v-if="publishState.status === 'pending' || publishState.status === 'busy'" class="hint">
          It was being published when the account changed, and it may have been published under that
          account. Discarding the draft doesn’t undo that.
        </p>
        <button
          class="button"
          type="button"
          :aria-disabled="publishState.status === 'busy'"
          @click="discardDraft"
        >
          Discard draft
        </button>
      </section>
      <PhotoApproachChoice
        v-else-if="step === 'choose'"
        :current="approach"
        @choose="chooseApproach"
      />
      <PostingForm
        v-else-if="step === 'edit' && approach"
        v-model:items="items"
        v-model:group-photo="groupPhoto"
        v-model:show-identity="showIdentity"
        :approach="approach"
        @change-approach="step = 'choose'"
        @next="step = 'location'"
      />
      <PickupLocationPicker
        v-else-if="step === 'location'"
        v-model="pickupLocation"
        v-model:address="pickupAddress"
        v-model:filled-address="filledPickupAddress"
        @back="step = 'edit'"
        @review="step = 'review'"
      />
      <DraftReview
        v-else-if="step === 'review' && approach && pickupLocation"
        :approach="approach"
        :items="items"
        :group-photo="groupPhoto"
        :pickup-location="pickupLocation"
        :pickup-address="pickupAddress"
        :show-identity="showIdentity"
        :publish-state="publishState"
        @edit="step = 'edit'"
        @edit-location="step = 'location'"
        @publish="publish"
        @retry="retryPublish"
        @stop-trying="stopTrying"
      />
      <section v-else-if="step === 'published'" class="panel published">
        <p class="published-text">
          <CircleCheckIcon :size="22" aria-hidden="true" />
          Your items are published.
        </p>
        <p class="hint">
          They aren’t on the Explore map yet, because it still shows demo listings.
        </p>
        <button class="button button-primary" type="button" @click="step = 'choose'">
          Post more items
        </button>
      </section>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.draft-hint {
  margin-bottom: 1.25rem;
}

.other-account,
.published {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
}

.other-account-text,
.published-text {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin: 0;
  font-weight: 600;
}
</style>
