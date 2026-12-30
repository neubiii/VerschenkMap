<script setup lang="ts">
import { computed, onBeforeUnmount, provide, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { CheckIcon, RotateCwIcon } from '@lucide/vue'
import { trackChange } from '@/accountChanges'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import { focusPageHeading } from '@/components/layout/focusPageHeading'
import { confirmLogOutKey } from '@/features/auth/auth'
import { useAuthStore } from '@/features/auth/authStore'
import { itemCountText } from '@/features/discovery/postingText'
import EditItemsStep from './EditItemsStep.vue'
import ExitEditing from './ExitEditing.vue'
import { fetchOwnPosting, type EditablePosting } from './ownPostings'
import PickupLocationPicker from './PickupLocationPicker.vue'
import { DRAFT_STEPS, hasTitle, type DraftStep, type PhotoApproach } from './postingDraft'
import {
  canReplaceGroupPhoto,
  changesOf,
  deleteSuperseded,
  discardPhotos,
  finishPhotos,
  isStored,
  rebase,
  savePosting,
  toEdit,
  toEditedPhotos,
  type EditedPhotos,
  type PostingEdit,
} from './postingEdit'
import PostingReview from './PostingReview.vue'
import PostingSteps from './PostingSteps.vue'
import StepNavigation from './StepNavigation.vue'

const props = defineProps<{ postingId: string }>()

type State =
  | { status: 'loading' | 'failed' | 'missing' }
  | { status: 'loaded'; userId: string; posting: EditablePosting }

const STEP_HEADINGS: Record<DraftStep, string> = {
  choose: 'Edit posting',
  edit: 'Edit your items',
  location: 'Edit pickup location',
  review: 'Review your changes',
}
const FIRST_STEP = DRAFT_STEPS.indexOf('edit')
const POSTED_ITEMS = { name: 'profile', query: { tab: 'posted' } }

const route = useRoute()
const router = useRouter()
const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

const state = shallowRef<State>({ status: 'loading' })
const edit = ref<PostingEdit>()
const step = ref<DraftStep>('edit')
const notice = ref('')
const saveError = ref('')
const saving = ref(false)
const progress = ref('')
let photos: EditedPhotos | undefined
// Stays set after the read, so a save's answer can tell whether the page still shows its
// posting.
let request: AbortController | undefined

const approach = computed<PhotoApproach | undefined>(() => {
  if (state.value.status !== 'loaded') return undefined
  const { groupPhotoUrl, items } = state.value.posting
  if (groupPhotoUrl) return 'group'
  return items.some((item) => item.photoUrl) ? 'individual' : undefined
})
const changes = computed(() =>
  state.value.status === 'loaded' && edit.value
    ? changesOf(state.value.posting, edit.value)
    : undefined,
)
const groupPhotoReplaceable = computed(
  () => state.value.status === 'loaded' && canReplaceGroupPhoto(state.value.posting),
)
const reviewItems = computed(
  () => edit.value?.items.map((item) => ({ ...item, photo: item.newPhoto ?? item.photo })) ?? [],
)
const replacesPhotos = computed(
  () => !!changes.value?.groupPhoto || !!changes.value?.changed_items.some(({ photo }) => photo),
)
const hasUnsaved = computed(() => changes.value !== undefined)
const openUpTo = computed(() =>
  edit.value?.items.every(hasTitle) ? DRAFT_STEPS.length - 1 : FIRST_STEP,
)

async function read(): Promise<EditablePosting | 'missing' | 'failed' | undefined> {
  request?.abort()
  request = undefined
  const userId = currentUser.value?.id
  if (!userId) return undefined
  const current = new AbortController()
  request = current
  try {
    const posting = await fetchOwnPosting(userId, props.postingId, current.signal)
    if (current !== request || currentUser.value?.id !== userId) return undefined
    state.value = posting ? { status: 'loaded', userId, posting } : { status: 'missing' }
    return posting ?? 'missing'
  } catch {
    return current === request ? 'failed' : undefined
  }
}

// A running save handles its photos itself.
function leavePhotos() {
  if (photos && !saving.value) discardPhotos(photos)
  photos = undefined
}

async function load() {
  leavePhotos()
  state.value = { status: 'loading' }
  edit.value = undefined
  step.value = 'edit'
  notice.value = saveError.value = ''
  saving.value = false
  const posting = await read()
  if (posting === 'failed') state.value = { status: 'failed' }
  else if (posting && posting !== 'missing' && currentUser.value) {
    photos = toEditedPhotos(currentUser.value.id, posting)
    edit.value = toEdit(posting)
  }
}

function retry() {
  focusPageHeading(heading.value)
  void load()
}

function openStep(target: DraftStep) {
  const index = DRAFT_STEPS.indexOf(target)
  if (saving.value || index < FIRST_STEP || index > openUpTo.value) return
  step.value = target
}

function finish() {
  edit.value = undefined
  void router.replace({ ...POSTED_ITEMS, state: { postingSaved: true } })
}

async function save(newDisplayName?: string) {
  const current = state.value
  const sent = changes.value
  if (current.status !== 'loaded' || !sent || saving.value || !photos || !request) return
  const ownRequest = request
  const ownPhotos = photos
  saving.value = true
  progress.value = ''
  notice.value = saveError.value = ''
  const outcome = await trackChange(
    current.userId,
    'postings',
    savePosting({
      posting: current.posting,
      changes: sent,
      photos: ownPhotos,
      newDisplayName,
      signal: ownRequest.signal,
      onProgress: (message) => {
        if (ownRequest === request) progress.value = message
      },
    }),
  )
  if (ownRequest !== request || outcome.status === 'cancelled') return

  if (outcome.status === 'saved') {
    finish()
    return
  }
  if (outcome.status === 'failed') {
    saving.value = false
    saveError.value = outcome.message
    return
  }

  const posting = await read()
  if (posting === undefined) return
  saving.value = false
  if (posting === 'missing') return
  if (posting === 'failed') {
    saveError.value =
      outcome.status === 'outdated'
        ? 'Nothing was saved, because the posting changed meanwhile, and it couldn’t be loaded again. Check your connection and try again.'
        : 'Your changes couldn’t be confirmed, and the posting couldn’t be loaded again to check them. Trying again is safe.'
    return
  }
  if (isStored(sent, posting, ownPhotos)) {
    finishPhotos(ownPhotos, posting.photoPaths)
    finish()
    return
  }
  if (edit.value) edit.value = rebase(sent, edit.value, posting, ownPhotos)
  deleteSuperseded(ownPhotos, posting.photoPaths)
  notice.value = unsavedNotice(outcome.status, current.posting, posting, !!sent.groupPhoto)
  focusPageHeading(heading.value)
}

function unsavedNotice(
  status: 'outdated' | 'unconfirmed',
  before: EditablePosting,
  now: EditablePosting,
  replacedGroupPhoto: boolean,
) {
  const takenCount = ({ items }: EditablePosting) =>
    items.filter((item) => item.status === 'taken').length
  const taken = takenCount(now) > takenCount(before)
  if (status === 'unconfirmed' && !taken) {
    return 'Your changes couldn’t be confirmed, and the posting doesn’t show them yet. They’re kept here, so you can save again.'
  }
  const start =
    status === 'outdated' ? 'Nothing was saved, because' : 'Your changes couldn’t be confirmed, and'
  const reason = taken ? 'an item was marked as taken' : 'the posting was changed'
  const photo =
    replacedGroupPhoto && !groupPhotoReplaceable.value
      ? ', the group photo can no longer be replaced'
      : ''
  const rest = hasUnsaved.value
    ? `and your ${taken ? 'other ' : ''}changes are kept. Check them before you save again.`
    : 'and there’s nothing left to save.'
  return `${start} ${reason} meanwhile. It’s shown as it is now${photo}, ${rest}`
}

function confirmLeaving() {
  if (!currentUser.value || !hasUnsaved.value) return true
  return window.confirm(
    saving.value
      ? 'Your changes are still being saved and may be stored even if you leave. Leave this page?'
      : 'You have changes that aren’t saved yet. Leave this page and lose them?',
  )
}

onBeforeRouteLeave(confirmLeaving)
onBeforeRouteUpdate((to, from) => to.path === from.path || confirmLeaving())
provide(confirmLogOutKey, confirmLeaving)

function onBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
}

watch(hasUnsaved, (value) => {
  if (value) window.addEventListener('beforeunload', onBeforeUnload)
  else window.removeEventListener('beforeunload', onBeforeUnload)
})

watch(step, () => focusPageHeading(heading.value), { flush: 'post' })

watch(step, () => {
  notice.value = saveError.value = ''
})

watch([() => currentUser.value?.id, () => props.postingId], load, { immediate: true })

watch(currentUser, (user) => {
  if (!user) router.replace({ name: 'sign-in', query: { redirect: route.path } })
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  leavePhotos()
  request?.abort()
  request = undefined
})
</script>

<template>
  <DashboardLayout>
    <header class="page-header">
      <div class="page-heading">
        <h1 ref="heading" class="page-title" tabindex="-1">
          {{ state.status === 'loaded' ? STEP_HEADINGS[step] : 'Edit posting' }}
        </h1>
        <p v-if="state.status === 'loaded'" class="hint">
          {{ itemCountText(state.posting) }}, posted
          {{ dateFormat.format(state.posting.createdAt) }}. Nothing changes until you save in the
          last step.
        </p>
      </div>
      <div v-if="state.status === 'loaded'" class="page-bar">
        <PostingSteps
          :step="step"
          :open-up-to="openUpTo"
          :open-from="FIRST_STEP"
          :locked="saving"
          @open="openStep"
        />
      </div>
    </header>

    <div class="page page-wide">
      <p v-if="state.status === 'loading'" class="hint" role="status">Loading your posting…</p>
      <div v-if="state.status === 'loading'" class="skeleton" aria-hidden="true"></div>

      <div v-else-if="state.status === 'failed'" class="panel list-message">
        <p class="field-error" role="alert">
          Your posting couldn’t be loaded. Check your connection and try again.
        </p>
        <button class="button button-secondary" type="button" @click="retry">
          <RotateCwIcon :size="18" aria-hidden="true" />
          Try again
        </button>
        <RouterLink class="button" :to="POSTED_ITEMS">See your posted items</RouterLink>
      </div>

      <div v-else-if="state.status === 'missing'" class="panel list-message">
        <p role="alert">You have no such posting. It may have been withdrawn.</p>
        <RouterLink class="button" :to="POSTED_ITEMS">See your posted items</RouterLink>
      </div>

      <template v-else-if="state.status === 'loaded' && edit">
        <StepNavigation :step="step" :open-from="FIRST_STEP" :locked="saving" @open="openStep">
          <ExitEditing />
        </StepNavigation>
        <p :class="['edit-notice', { notice }]" role="status">{{ notice }}</p>

        <div :key="step" class="appear">
          <EditItemsStep
            v-if="step === 'edit'"
            v-model:items="edit.items"
            v-model:new-group-photo="edit.newGroupPhoto"
            :approach="approach"
            :group-photo="state.posting.groupPhotoUrl"
            :group-photo-replaceable="groupPhotoReplaceable"
            @next="step = 'location'"
          />
          <PickupLocationPicker
            v-else-if="step === 'location'"
            v-model="edit.pickupLocation"
            v-model:address="edit.pickupAddress"
            v-model:filled-address="edit.filledPickupAddress"
            v-model:show-identity="edit.showIdentity"
            @review="step = 'review'"
          />
          <PostingReview
            v-else-if="edit.pickupLocation"
            :approach="approach"
            :items="reviewItems"
            :group-photo="edit.newGroupPhoto ?? state.posting.groupPhotoUrl"
            :pickup-location="edit.pickupLocation"
            :pickup-address="edit.pickupAddress"
            :show-identity="edit.showIdentity"
            :photos-readonly="!groupPhotoReplaceable"
            :busy="saving"
            :locked="saving"
            submit-verb="save"
            @edit="step = 'edit'"
            @edit-location="step = 'location'"
            @submit="save"
          >
            <template #action="{ submit, nameReady }">
              <button
                class="button button-primary"
                type="button"
                :aria-disabled="saving || !hasUnsaved || !nameReady"
                @click="saving || !hasUnsaved || submit()"
              >
                <CheckIcon :size="18" aria-hidden="true" />
                {{ saving ? 'Saving…' : 'Save changes' }}
              </button>
            </template>

            <p v-if="!hasUnsaved" class="hint">You haven’t changed anything yet.</p>
            <p v-if="replacesPhotos && !saving" class="hint">
              Anyone can see the photos you publish. Your new photos replace the current ones when
              you save. Embedded details, such as where a photo was taken, are removed first.
            </p>
            <p class="save-progress" role="status">{{ saving ? progress : '' }}</p>
            <p v-if="saveError" class="field-error" role="alert">{{ saveError }}</p>
          </PostingReview>
        </div>
      </template>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.edit-notice {
  margin-bottom: 1rem;
}

.save-progress {
  margin: 0;
  font-weight: 600;
}

.edit-notice:empty {
  margin: 0;
}
</style>
