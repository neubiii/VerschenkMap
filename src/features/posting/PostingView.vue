<script setup lang="ts">
import { computed, onUnmounted, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { CircleCheckIcon } from '@lucide/vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import { useAuthStore } from '@/features/auth/authStore'
import DraftReview from './DraftReview.vue'
import PhotoApproachChoice from './PhotoApproachChoice.vue'
import PickupLocationPicker from './PickupLocationPicker.vue'
import PostingForm from './PostingForm.vue'
import type { PhotoApproach } from './postingDraft'
import { usePostingStore, type PostingStep } from './postingStore'

const STEP_HEADINGS: Record<PostingStep, string> = {
  choose: 'Post free items',
  edit: 'Describe your items',
  location: 'Choose a pickup location',
  review: 'Review and publish',
  published: 'Posting published',
}

const { currentUser } = storeToRefs(useAuthStore())
const posting = usePostingStore()
const {
  approach,
  items,
  groupPhoto,
  showIdentity,
  pickupLocation,
  pickupAddress,
  filledPickupAddress,
  step,
  publishState,
  draftOwner,
} = storeToRefs(posting)
const { publish, retryPublish, stopTrying, discardDraft } = posting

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
