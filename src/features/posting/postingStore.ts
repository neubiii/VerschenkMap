import { ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import type { LatLngLiteral } from 'leaflet'
import { useAuthStore } from '@/features/auth/authStore'
import { createDraftItem, type DraftItem, type PhotoApproach } from './postingDraft'
import {
  discardUploads,
  publishPosting,
  retryPublishing,
  type PublishOutcome,
  type PublishState,
} from './publishing'

export type PostingStep = 'choose' | 'edit' | 'location' | 'review' | 'published'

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

  function resetDraft() {
    approach.value = undefined
    items.value = [createDraftItem()]
    groupPhoto.value = undefined
    showIdentity.value = false
    pickupLocation.value = undefined
    pickupAddress.value = filledPickupAddress.value = ''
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

  return {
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
    publish,
    retryPublish,
    stopTrying,
    discardDraft,
  }
})
