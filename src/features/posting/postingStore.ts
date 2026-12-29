import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import type { LatLngLiteral } from 'leaflet'
import { trackChange } from '@/accountChanges'
import { useAuthStore } from '@/features/auth/authStore'
import { createDraftItem, hasTitle, type DraftItem, type PhotoApproach } from './postingDraft'
import {
  discardUploads,
  publishPosting,
  retryPublishing,
  type PublishOutcome,
  type PublishState,
} from './publishing'

export const DRAFT_STEPS = ['choose', 'edit', 'location', 'review'] as const
export type DraftStep = (typeof DRAFT_STEPS)[number]
export const STEP_LABELS: Record<DraftStep, string> = {
  choose: 'Photos',
  edit: 'Items',
  location: 'Pickup',
  review: 'Review',
}
export type PostingStep = DraftStep | 'published'

// A store rather than PostingView's state, so the draft and its photos survive leaving the page,
// such as to sign in before publishing, and a publish in progress finishes even then. Only in
// memory: reloading the page discards the draft.
export const usePostingStore = defineStore('posting', () => {
  const auth = useAuthStore()

  const approach = ref<PhotoApproach>()
  const items = ref<DraftItem[]>([createDraftItem()])
  const groupPhoto = shallowRef<File>()
  const showIdentity = ref(false)
  const pickupLocation = ref<LatLngLiteral>()
  const pickupAddress = ref('')
  const filledPickupAddress = ref('')
  const step = ref<PostingStep>('choose')
  const furthestIndex = ref(0)
  const publishState = ref<PublishState>({ status: 'idle' })
  // The account the draft, and any publishing attempt, belongs to. A guest's draft goes to the
  // account that signs in, so drafting before signing in works; after that it never silently moves
  // on to another account, or back to being a guest's. A draft not started yet has nothing to
  // move, so it follows whoever is signed in, or no one.
  const draftOwner = ref<string>()

  watch(
    () => auth.currentUser?.id,
    (userId) => {
      if (!approach.value || (userId && !draftOwner.value)) draftOwner.value = userId
      // The confirmation is only for the account that published.
      if (step.value === 'published') step.value = 'choose'
    },
    { immediate: true },
  )

  watch(step, (current) => {
    const index = DRAFT_STEPS.findIndex((name) => name === current)
    furthestIndex.value = Math.max(furthestIndex.value, index)
  })

  // The last step that can be opened directly: already reached, with every step before it valid.
  const openUpTo = computed(() => {
    const valid = [!!approach.value, items.value.every(hasTitle), !!pickupLocation.value]
    const firstInvalid = valid.indexOf(false)
    return firstInvalid === -1 ? furthestIndex.value : Math.min(furthestIndex.value, firstInvalid)
  })

  // An attempt under way, or with an unknown outcome, is tied to the draft as it was sent.
  const locked = computed(() => ['busy', 'pending'].includes(publishState.value.status))

  function openStep(target: DraftStep) {
    if (locked.value || DRAFT_STEPS.indexOf(target) > openUpTo.value) return
    step.value = target
  }

  function resetDraft() {
    approach.value = undefined
    items.value = [createDraftItem()]
    groupPhoto.value = undefined
    showIdentity.value = false
    pickupLocation.value = undefined
    pickupAddress.value = filledPickupAddress.value = ''
    furthestIndex.value = 0
    publishState.value = { status: 'idle' }
    draftOwner.value = auth.currentUser?.id
  }

  function finishPublishing(outcome: PublishOutcome, publisherId: string) {
    if (outcome.status !== 'published') {
      publishState.value = outcome
      return
    }
    resetDraft()
    step.value = auth.currentUser?.id === publisherId ? 'published' : 'choose'
  }

  async function publish(newDisplayName?: string) {
    const { status } = publishState.value
    if ((status !== 'idle' && status !== 'failed') || !approach.value || !pickupLocation.value)
      return
    const publisherId = auth.currentUser?.id
    if (!publisherId || draftOwner.value !== publisherId) return
    const isGroup = approach.value === 'group'
    const setProgress = (progress: string) => (publishState.value = { status: 'busy', progress })

    setProgress('Publishing your posting…')
    finishPublishing(
      await trackChange(
        publisherId,
        'postings',
        publishPosting(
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
      ),
      publisherId,
    )
  }

  async function retryPublish() {
    const state = publishState.value
    if (state.status !== 'pending') return
    publishState.value = { status: 'busy', progress: 'Trying again to publish your posting…' }
    const { userId } = state.attempt
    finishPublishing(await trackChange(userId, 'postings', retryPublishing(state.attempt)), userId)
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

  return {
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
    openStep,
    publish,
    retryPublish,
    stopTrying,
    discardDraft,
  }
})
