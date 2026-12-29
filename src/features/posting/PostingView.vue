<script setup lang="ts">
import { computed, onUnmounted, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { CheckIcon, SquarePlusIcon } from '@lucide/vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import { focusPageHeading } from '@/components/layout/focusPageHeading'
import { useAuthStore } from '@/features/auth/authStore'
import DraftReview from './DraftReview.vue'
import PhotoApproachChoice from './PhotoApproachChoice.vue'
import PickupLocationPicker from './PickupLocationPicker.vue'
import type { PostingStep } from './postingDraft'
import PostingForm from './PostingForm.vue'
import PostingSteps from './PostingSteps.vue'
import { usePostingStore } from './postingStore'

const STEP_HEADINGS: Record<PostingStep, string> = {
  choose: 'Post free items',
  edit: 'Describe your items',
  location: 'Pickup location',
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
  openUpTo,
  locked,
  publishState,
  draftOwner,
} = storeToRefs(posting)
const { openStep, publish, retryPublish, stopTrying, discardDraft } = posting

const heading = useTemplateRef<HTMLHeadingElement>('heading')

// A guest's draft stays usable while signed out and needs a sign-in to publish. An account's draft
// is hidden from everyone else, signed in or not.
const ownedByOtherAccount = computed(
  () => !!draftOwner.value && currentUser.value?.id !== draftOwner.value,
)

// The focused button disappears with its step, so focus moves to the new heading.
watch(step, () => focusPageHeading(heading.value), { flush: 'post' })

// An error from an earlier attempt may no longer apply once the draft is edited.
watch(step, () => {
  if (publishState.value.status === 'failed') publishState.value = { status: 'idle' }
})

// The success message is shown once; coming back starts a new posting.
onUnmounted(() => {
  if (step.value === 'published') step.value = 'choose'
})
</script>

<template>
  <DashboardLayout>
    <header class="page-header">
      <div class="page-heading">
        <h1 ref="heading" class="page-title" tabindex="-1">
          {{ ownedByOtherAccount ? 'Draft of another account' : STEP_HEADINGS[step] }}
        </h1>
        <p v-if="step !== 'published' && !ownedByOtherAccount" class="hint">
          Reloading or closing this tab discards your draft.
        </p>
      </div>
      <div v-if="!ownedByOtherAccount" class="page-bar">
        <PostingSteps :step="step" :open-up-to="openUpTo" :locked="locked" @open="openStep" />
      </div>
    </header>

    <div class="page page-wide">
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
          class="button danger"
          type="button"
          :aria-disabled="publishState.status === 'busy'"
          @click="discardDraft"
        >
          Discard draft
        </button>
      </section>
      <div v-else :key="step" class="appear">
        <PhotoApproachChoice v-if="step === 'choose'" v-model="approach" @next="step = 'edit'" />
        <PostingForm
          v-else-if="step === 'edit' && approach"
          v-model:items="items"
          v-model:group-photo="groupPhoto"
          :approach="approach"
          @next="step = 'location'"
          @back="openStep('choose')"
        />
        <PickupLocationPicker
          v-else-if="step === 'location'"
          v-model="pickupLocation"
          v-model:address="pickupAddress"
          v-model:filled-address="filledPickupAddress"
          v-model:show-identity="showIdentity"
          @review="step = 'review'"
          @back="openStep('edit')"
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
          @back="openStep('location')"
          @publish="publish"
          @retry="retryPublish"
          @stop-trying="stopTrying"
        />
        <section v-else-if="step === 'published'" class="panel list-message">
          <span class="list-message-icon published-icon">
            <CheckIcon :size="28" :stroke-width="3" aria-hidden="true" />
          </span>
          <p>
            <strong class="published-text">Your items are on the map.</strong>
            People nearby can now find them.
          </p>
          <div class="published-actions">
            <button class="button button-primary" type="button" @click="step = 'choose'">
              <SquarePlusIcon :size="18" aria-hidden="true" />
              Post more items
            </button>
            <RouterLink class="button" :to="{ name: 'profile', query: { tab: 'posted' } }"
              >See your posted items</RouterLink
            >
          </div>
        </section>
      </div>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.other-account {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
}

.other-account-text {
  margin: 0;
  font-weight: 600;
}

.published-text {
  display: block;
  font-size: 1.25rem;
}

.published-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  justify-content: center;
}

@media (prefers-reduced-motion: no-preference) {
  .published-icon {
    animation: published 320ms cubic-bezier(0.2, 0, 0, 1);
  }
}

@keyframes published {
  from {
    opacity: 0;
    transform: scale(0.6);
  }
}
</style>
