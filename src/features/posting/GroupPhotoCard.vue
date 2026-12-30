<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute } from 'vue-router'
import { InfoIcon, LogInIcon, SparklesIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import { supabase } from '@/supabase'
import { AI_PHOTO_MAX_BYTES, suggestItems, type ItemSuggestion } from './itemSuggestions'
import PhotoInput from './PhotoInput.vue'

const photo = defineModel<File>()

const props = defineProps<{
  draftIsEmpty?: boolean
  storedPhoto?: string
  existingItems?: ItemSuggestion[]
  reportedCount?: number
}>()

const emit = defineEmits<{
  suggested: [suggestions: ItemSuggestion[], photo: File]
}>()

const LONG_WAIT_MS = 8_000

const route = useRoute()
const { currentUser } = storeToRefs(useAuthStore())

const suggestButton = useTemplateRef<HTMLButtonElement>('suggestButton')
const cancelButton = useTemplateRef<HTMLButtonElement>('cancelButton')

const request = shallowRef<AbortController>()
const status = ref('')
const error = ref('')
const added = ref(false)
let longWait: ReturnType<typeof setTimeout> | undefined

const tooLarge = computed(() => (photo.value?.size ?? 0) > AI_PHOTO_MAX_BYTES)
const editing = computed(() => props.existingItems !== undefined)
const mayFill = computed(() =>
  props.existingItems ? props.existingItems.length > 0 : props.draftIsEmpty,
)
const existingTexts = computed(() =>
  JSON.stringify(props.existingItems?.map(({ title, description }) => [title, description])),
)
const canSuggest = computed(() => !!photo.value && !tooLarge.value && mayFill.value)

const hint = computed(() => {
  if (!supabase) {
    return 'Not available: this copy of VerschenkMap isn’t connected to a Supabase project.'
  }
  if (!currentUser.value || added.value) return ''
  if (!mayFill.value && editing.value) {
    return 'Every item is reported collected, so there’s nothing to fill in.'
  }
  if (!mayFill.value) return 'Only fills an empty item list. You’ve already added something.'
  if (!photo.value) return 'Add a photo first.'
  if (tooLarge.value) return 'Works with photos up to 4 MB. Choose a smaller one.'
  return ''
})

function abortRequest() {
  clearTimeout(longWait)
  request.value?.abort()
  request.value = undefined
}

watch([photo, () => currentUser.value?.id], () => {
  abortRequest()
  status.value = error.value = ''
  added.value = false
})

watch(
  () => props.draftIsEmpty,
  (empty) => {
    if (empty || !request.value) return
    abortRequest()
    status.value = 'Stopped, because you started adding items yourself.'
  },
)

watch(existingTexts, () => {
  if (!request.value) return
  abortRequest()
  status.value = 'Stopped, because you changed an item yourself.'
})

onUnmounted(abortRequest)

async function returnFocus() {
  await nextTick()
  if (!document.activeElement || document.activeElement === document.body) {
    suggestButton.value?.focus()
  }
}

function cancel() {
  abortRequest()
  status.value = 'Cancelled.'
  void returnFocus()
}

function filledText(count: number) {
  const found = `${count} ${count === 1 ? 'item' : 'items'} found`
  const existing = props.existingItems?.length ?? count
  const check = `Check and edit ${Math.min(count, existing) === 1 ? 'it' : 'them'} before you continue.`
  const reported = props.reportedCount ?? 0
  const has = reported ? `${existing} not reported collected` : existing
  const kept = reported
    ? ` ${reported === 1 ? 'The item reported collected stays as it is' : 'The items reported collected stay as they are'}.`
    : ''
  if (count > existing) {
    const filled = existing === 1 ? 'only the first is' : `only the first ${existing} are`
    return `${found}, but your posting has ${has}, so ${filled} filled in.${kept} ${check}`
  }
  if (count < existing) {
    const rest = existing - count
    const unchanged = rest === 1 ? 'last one is' : `last ${rest} are`
    return `${found} and filled in. Your posting has ${has}, so the ${unchanged} unchanged.${kept} ${check}`
  }
  return `${found} and filled in.${kept} ${check}`
}

async function suggest() {
  const file = photo.value
  const userId = currentUser.value?.id
  if (request.value || !file || !userId || !canSuggest.value) return
  const texts = existingTexts.value
  const controller = new AbortController()
  request.value = controller
  error.value = ''
  status.value = 'Identifying the items in your photo…'
  longWait = setTimeout(() => {
    status.value = 'Still working. This can take up to a minute…'
  }, LONG_WAIT_MS)
  void nextTick(() => cancelButton.value?.focus())

  const outcome = await suggestItems(file, userId, controller.signal)
  if (request.value !== controller) return
  clearTimeout(longWait)
  request.value = undefined
  // Watchers may not have run yet for a change made just before the answer arrived.
  if (
    photo.value !== file ||
    currentUser.value?.id !== userId ||
    !mayFill.value ||
    existingTexts.value !== texts
  ) {
    status.value = 'Cancelled.'
    return
  }

  if (outcome.status === 'failed') {
    status.value = ''
    error.value = outcome.message
    void returnFocus()
    return
  }
  const count = outcome.items.length
  if (!count) {
    status.value = editing.value
      ? 'No items were recognised in this photo. Your texts stay as they are.'
      : 'No items were recognised in this photo. Add them yourself.'
    void returnFocus()
    return
  }
  added.value = true
  status.value = filledText(count)
  emit('suggested', outcome.items, file)
}
</script>

<template>
  <div class="item-card" role="group" aria-label="Group photo">
    <div :inert="!!request">
      <span class="item-tag on-photo" aria-hidden="true">Group photo</span>
      <PhotoInput v-model="photo" photo-of="all items" :stored-photo="storedPhoto" />
      <div v-if="!editing || photo" class="about">
        <p v-if="!editing" class="hint rules">JPEG, PNG or WebP, up to 5 MB</p>
        <div class="ai">
          <p class="pitch">
            {{
              editing
                ? 'Let AI identify the items in your new photo and replace your titles and descriptions in order.'
                : 'Let AI identify the items in your photo and fill in the posting form for you.'
            }}
          </p>
          <details class="privacy">
            <summary class="icon-button compact" title="How AI uses your photo">
              <InfoIcon :size="16" aria-hidden="true" />
              <span class="visually-hidden">How AI uses your photo</span>
            </summary>
            “Suggest items” sends a copy of this photo to Cloudflare for analysis, without embedded
            details such as where it was taken. VerschenkMap doesn’t store that copy.
          </details>
        </div>
        <p v-if="hint" id="suggest-hint" class="hint">{{ hint }}</p>
      </div>
    </div>

    <div :class="request ? 'progress' : 'outcome'">
      <span v-if="request" class="progress-mark" aria-hidden="true">
        <SparklesIcon :size="26" />
      </span>
      <p :class="{ done: added }" role="status">{{ status }}</p>
      <p v-if="error" class="field-error" role="alert">{{ error }}</p>
      <button v-if="request" ref="cancelButton" class="button" type="button" @click="cancel">
        Cancel<span class="visually-hidden"> suggestions</span>
      </button>
    </div>

    <div v-if="supabase && !added && (!editing || photo)" class="action" :inert="!!request">
      <RouterLink
        v-if="!currentUser"
        class="button button-secondary"
        :to="{ name: 'sign-in', query: { redirect: route.path } }"
      >
        <LogInIcon :size="18" aria-hidden="true" />
        Sign in to use AI
      </RouterLink>
      <button
        v-else
        ref="suggestButton"
        class="button button-secondary"
        type="button"
        :aria-disabled="!canSuggest"
        :aria-describedby="hint ? 'suggest-hint' : undefined"
        @click="suggest"
      >
        <SparklesIcon :size="18" aria-hidden="true" />
        Suggest items
      </button>
    </div>
  </div>
</template>

<style scoped>
.about {
  display: grid;
  gap: 0.375rem;
  padding: 0.375rem 0.375rem 0;
}

.rules {
  font-size: 0.8125rem;
}

.ai {
  position: relative;
}

.pitch {
  margin: 0;
  padding-right: 2.25rem;
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.4;
}

.privacy {
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.privacy[open] {
  padding-top: 0.375rem;
}

.privacy summary {
  position: absolute;
  top: -0.25rem;
  right: 0;
}

.outcome {
  padding: 0 0.375rem;
}

.outcome p {
  margin: 0.375rem 0 0;
  font-size: 0.875rem;
}

.outcome p:empty {
  display: none;
}

.outcome .done {
  padding: 0.625rem 0.75rem;
  font-weight: 600;
  background: var(--color-accent-light);
  border-radius: var(--radius-control);
}

.action {
  display: grid;
  margin-top: auto;
  padding: 0.625rem 0.375rem 0.375rem;
}

.action .button {
  padding-inline: 0.75rem;
}

.action [aria-disabled='true'] {
  cursor: not-allowed;
}

.progress {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: grid;
  gap: 0.875rem;
  align-content: center;
  justify-items: center;
  padding: 1rem;
  overflow: hidden;
  text-align: center;
  background: rgb(255 255 255 / 0.95);
  border-radius: inherit;
}

.progress p {
  margin: 0;
  font-weight: 600;
}

.progress-mark {
  position: relative;
  display: grid;
  place-items: center;
  width: 4rem;
  height: 4rem;
  background: var(--color-accent);
  border-radius: 50%;
}

.progress-mark::after {
  position: absolute;
  inset: -0.375rem;
  content: '';
  border: 2px solid var(--color-line);
  border-top-color: var(--color-ink);
  border-radius: 50%;
}

@media (prefers-reduced-motion: no-preference) {
  .progress {
    animation: progress-in 200ms ease-out;
  }

  .progress-mark::after {
    animation: progress-turn 1.1s linear infinite;
  }

  .progress-mark svg {
    animation: progress-twinkle 900ms ease-in-out infinite alternate;
  }
}

@keyframes progress-in {
  from {
    opacity: 0;
  }
}

@keyframes progress-turn {
  to {
    rotate: 1turn;
  }
}

@keyframes progress-twinkle {
  to {
    opacity: 0.6;
    scale: 0.82;
  }
}
</style>
