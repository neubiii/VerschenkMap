<script setup lang="ts">
import { nextTick, ref, shallowRef, useTemplateRef } from 'vue'
import type { LatLngLiteral } from 'leaflet'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import DraftReview from './DraftReview.vue'
import PhotoApproachChoice from './PhotoApproachChoice.vue'
import PickupLocationPicker from './PickupLocationPicker.vue'
import PostingForm from './PostingForm.vue'
import { createDraftItem, type DraftItem, type PhotoApproach } from './postingDraft'
// Loaded here because every posting step renders only inside this view.
import './posting.css'

type Step = 'choose' | 'edit' | 'location' | 'review'

const STEP_HEADINGS: Record<Step, string> = {
  choose: 'Post free items',
  edit: 'Describe your items',
  location: 'Choose a pickup location',
  review: 'Review your draft',
}

// The draft lives here rather than in the steps, so moving between them keeps it. Both photo
// approaches share the items, and switching approach only changes which photos are used, so
// nothing the donor entered is lost.
const approach = ref<PhotoApproach>()
const items = ref<DraftItem[]>([createDraftItem()])
const groupPhoto = shallowRef<File>()
const showIdentity = ref(false)
const pickupLocation = ref<LatLngLiteral>()
const step = ref<Step>('choose')
const heading = useTemplateRef<HTMLHeadingElement>('heading')

// The focused button disappears with its step, so focus moves to the new heading, which also
// scrolls the step into view.
async function showStep(next: Step) {
  step.value = next
  await nextTick()
  heading.value?.focus()
}

function chooseApproach(next: PhotoApproach) {
  approach.value = next
  showStep('edit')
}
</script>

<template>
  <DashboardLayout>
    <div class="posting">
      <h1 ref="heading" class="posting-title" tabindex="-1">{{ STEP_HEADINGS[step] }}</h1>
      <p class="draft-notice">
        <strong>Local draft.</strong> It stays on this page only: it isn't published, saved to a
        server or shown on the Explore map, and leaving or reloading the page discards it.
      </p>

      <PhotoApproachChoice v-if="step === 'choose'" :current="approach" @choose="chooseApproach" />
      <PostingForm
        v-else-if="step === 'edit' && approach"
        v-model:items="items"
        v-model:group-photo="groupPhoto"
        v-model:show-identity="showIdentity"
        :approach="approach"
        @change-approach="showStep('choose')"
        @next="showStep('location')"
      />
      <PickupLocationPicker
        v-else-if="step === 'location'"
        v-model="pickupLocation"
        @back="showStep('edit')"
        @review="showStep('review')"
      />
      <DraftReview
        v-else-if="approach && pickupLocation"
        :approach="approach"
        :items="items"
        :group-photo="groupPhoto"
        :pickup-location="pickupLocation"
        :show-identity="showIdentity"
        @edit="showStep('edit')"
        @edit-location="showStep('location')"
      />
    </div>
  </DashboardLayout>
</template>

<style scoped>
.posting {
  width: 100%;
  max-width: 42rem;
  margin: 0 auto;
  padding: 1.5rem calc(1.5rem + env(safe-area-inset-right)) 2.5rem 1.5rem;
}

.posting-title {
  margin: 0 0 0.75rem;
  font-size: 1.5rem;
  line-height: 1.25;
  letter-spacing: -0.01em;
}

/* Focus is moved here programmatically; it is not a control, so it needs no focus ring. */
.posting-title:focus {
  outline: none;
}

.draft-notice {
  margin: 0 0 1.25rem;
  padding: 0.625rem 0.875rem;
  font-size: 0.9375rem;
  background: color-mix(in srgb, var(--color-accent) 25%, var(--color-surface));
  border: 1px solid color-mix(in srgb, var(--color-accent) 70%, black);
  border-radius: 0.5rem;
}

@media (width < 48rem) {
  .posting {
    padding: calc(1rem + env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) 1.5rem
      max(1rem, env(safe-area-inset-left));
  }
}
</style>
