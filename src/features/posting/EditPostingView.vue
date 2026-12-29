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
import { hasTitle, type PhotoApproach } from './postingDraft'
import { changesOf, rebase, savePosting, toEdit, type PostingEdit } from './postingEdit'
import PostingReview from './PostingReview.vue'
import PostingSteps from './PostingSteps.vue'
import { DRAFT_STEPS, type DraftStep } from './postingStore'

const props = defineProps<{ postingId: string }>()

// `userId` is the account the posting belongs to; the changes are sent as that account.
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
// The latest read. It stays set afterwards, so an answer to a save can tell whether the page still
// shows the posting it was sent for.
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
const hasUnsaved = computed(() => changes.value !== undefined)
const openUpTo = computed(() =>
  edit.value?.items.every(hasTitle) ? DRAFT_STEPS.length - 1 : FIRST_STEP,
)

// `undefined` if a newer read, another account or leaving replaced this one.
async function read(): Promise<EditablePosting | 'missing' | 'failed' | undefined> {
  request?.abort()
  request = undefined
  const userId = currentUser.value?.id
  if (!userId) return undefined
  const current = new AbortController()
  request = current
  try {
    const posting = await fetchOwnPosting(userId, props.postingId, current.signal)
    if (current !== request) return undefined
    state.value = posting ? { status: 'loaded', userId, posting } : { status: 'missing' }
    return posting ?? 'missing'
  } catch {
    return current === request ? 'failed' : undefined
  }
}

// Resets to loading first, so one account's posting is never shown while another's loads.
async function load() {
  state.value = { status: 'loading' }
  edit.value = undefined
  step.value = 'edit'
  notice.value = saveError.value = ''
  saving.value = false
  const posting = await read()
  if (posting === 'failed') state.value = { status: 'failed' }
  else if (posting && posting !== 'missing') edit.value = toEdit(posting)
}

// The retry button disappears while loading, so focus moves to the heading.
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
  if (current.status !== 'loaded' || !sent || saving.value) return
  const ownRequest = request
  saving.value = true
  notice.value = saveError.value = ''
  const outcome = await trackChange(
    current.userId,
    'postings',
    savePosting(current.userId, current.posting.id, sent, newDisplayName),
  )
  if (ownRequest !== request) return

  if (outcome.status === 'saved') {
    finish()
    return
  }
  if (outcome.status === 'failed') {
    saving.value = false
    saveError.value = outcome.message
    return
  }

  // Reading the posting again shows what is stored. Only the changes it doesn't have stay unsaved.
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
  if (edit.value) edit.value = rebase(sent, edit.value, posting)
  if (outcome.status === 'unconfirmed' && !hasUnsaved.value) {
    finish()
    return
  }
  notice.value =
    outcome.status === 'outdated'
      ? 'Nothing was saved, because an item was marked as taken meanwhile. It’s shown as it is now, and your other changes are kept. Check them before you save again.'
      : 'Your changes couldn’t be confirmed, and the posting doesn’t show them yet. They’re kept here, so you can save again.'
  focusPageHeading(heading.value)
}

function confirmLeaving() {
  // Signed out already: the changes belong to an account that is no longer here.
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

// Reloading or closing the tab. Browsers show their own text.
function onBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
}

watch(hasUnsaved, (value) => {
  if (value) window.addEventListener('beforeunload', onBeforeUnload)
  else window.removeEventListener('beforeunload', onBeforeUnload)
})

// As in PostingView: the focused button disappears with its step.
watch(step, () => focusPageHeading(heading.value), { flush: 'post' })

// Messages about an earlier save may no longer apply once the posting is edited.
watch(step, () => {
  notice.value = saveError.value = ''
})

watch([() => currentUser.value?.id, () => props.postingId], load, { immediate: true })

// Covers signing out here or in another tab, and a session that can no longer be refreshed.
watch(currentUser, (user) => {
  if (!user) router.replace({ name: 'sign-in', query: { redirect: route.path } })
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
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
        <p :class="['edit-notice', { notice }]" role="status">{{ notice }}</p>

        <div :key="step" class="appear">
          <EditItemsStep
            v-if="step === 'edit'"
            v-model:items="edit.items"
            :approach="approach"
            :group-photo="state.posting.groupPhotoUrl"
            @next="step = 'location'"
          />
          <PickupLocationPicker
            v-else-if="step === 'location'"
            v-model="edit.pickupLocation"
            v-model:address="edit.pickupAddress"
            v-model:filled-address="edit.filledPickupAddress"
            v-model:show-identity="edit.showIdentity"
            @review="step = 'review'"
            @back="openStep('edit')"
          >
            <template #exit><ExitEditing /></template>
          </PickupLocationPicker>
          <PostingReview
            v-else-if="edit.pickupLocation"
            :approach="approach"
            :items="edit.items"
            :group-photo="state.posting.groupPhotoUrl"
            :pickup-location="edit.pickupLocation"
            :pickup-address="edit.pickupAddress"
            :show-identity="edit.showIdentity"
            photos-readonly
            :busy="saving"
            :locked="saving"
            submit-verb="save"
            @edit="step = 'edit'"
            @edit-location="step = 'location'"
            @back="openStep('location')"
            @submit="save"
          >
            <template #exit><ExitEditing /></template>
            <template #action="{ submit, nameReady }">
              <!-- aria-disabled rather than disabled, so the button keeps focus while saving. -->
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

.edit-notice:empty {
  margin: 0;
}
</style>
