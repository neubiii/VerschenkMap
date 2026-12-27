<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute } from 'vue-router'
import { LogInIcon, SparklesIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import { supabase } from '@/supabase'
import { AI_PHOTO_MAX_BYTES, suggestItems, type ItemSuggestion } from './itemSuggestions'

const props = defineProps<{
  photo: File
  draftIsEmpty: boolean
}>()

const emit = defineEmits<{
  suggested: [suggestions: ItemSuggestion[], photo: File]
}>()

const CANCELLED = 'Suggestions cancelled because the items changed.'

const route = useRoute()
const { currentUser } = storeToRefs(useAuthStore())

const request = shallowRef<AbortController>()
const status = ref('')
const error = ref('')
// Suggestions for this photo filled the draft, so the empty-list hint would only repeat it.
const added = ref(false)

const tooLarge = computed(() => props.photo.size > AI_PHOTO_MAX_BYTES)

function abortRequest() {
  const running = !!request.value
  request.value?.abort()
  request.value = undefined
  return running
}

watch([() => props.photo, () => currentUser.value?.id], () => {
  abortRequest()
  status.value = error.value = ''
  added.value = false
})

watch(
  () => props.draftIsEmpty,
  (isEmpty) => {
    if (added.value && !isEmpty) return
    const wasRunning = abortRequest()
    status.value = wasRunning ? CANCELLED : ''
    error.value = ''
    added.value = false
  },
)

onUnmounted(abortRequest)

async function suggest() {
  const { photo } = props
  const userId = currentUser.value?.id
  if (request.value || !userId || tooLarge.value || !props.draftIsEmpty) return
  const controller = new AbortController()
  request.value = controller
  status.value = 'Analysing the photo…'
  error.value = ''

  const outcome = await suggestItems(photo, userId, controller.signal)
  if (request.value !== controller) return
  request.value = undefined
  // Watchers may not have run yet for a change made just before the answer arrived.
  if (props.photo !== photo || currentUser.value?.id !== userId || !props.draftIsEmpty) {
    status.value = CANCELLED
    return
  }

  if (outcome.status === 'failed') {
    status.value = ''
    error.value = outcome.message
    return
  }
  const count = outcome.items.length
  if (!count) {
    status.value = 'No items were recognised in this photo. Add them to the list yourself.'
    return
  }
  added.value = true
  status.value = `Added ${count} suggested ${count === 1 ? 'item' : 'items'}. Check and edit them in the list.`
  emit('suggested', outcome.items, photo)
}
</script>

<template>
  <div class="item-suggestions">
    <h3 class="title">
      <SparklesIcon :size="18" aria-hidden="true" />
      Let AI suggest the items
    </h3>
    <p class="hint">
      You check and edit them afterwards. The photo is sent to Cloudflare for analysis; VerschenkMap
      only stores it if you publish.
    </p>
    <p v-if="!supabase" class="hint">
      Suggestions aren’t available: this copy of VerschenkMap isn’t connected to a Supabase project.
    </p>
    <RouterLink
      v-else-if="!currentUser"
      class="button"
      :to="{ name: 'sign-in', query: { redirect: route.path } }"
    >
      <LogInIcon :size="18" aria-hidden="true" />
      Sign in to get suggestions
    </RouterLink>
    <p v-else-if="tooLarge" class="hint">
      Suggestions work with photos up to 4 MB. Choose a smaller photo, or add the items yourself.
    </p>
    <p v-else-if="!draftIsEmpty && !added" class="hint">
      Suggestions only fill an empty item list. To use them, remove or clear the items.
    </p>
    <!-- aria-disabled rather than disabled, so the button keeps focus while the request runs. -->
    <button
      v-else-if="draftIsEmpty"
      class="button button-secondary"
      type="button"
      :aria-disabled="!!request"
      @click="suggest"
    >
      <SparklesIcon :class="{ analysing: request }" :size="18" aria-hidden="true" />
      {{ request ? 'Suggesting items…' : 'Suggest items' }}
    </button>
    <p class="hint" role="status">{{ status }}</p>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.item-suggestions {
  display: grid;
  gap: 0.5rem;
  justify-items: start;
  margin-top: 1rem;
  padding: 0.875rem 1rem 1rem;
  background: var(--color-accent-soft);
  border-radius: var(--radius-control);
}

.title {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin: 0;
  font-size: 1rem;
}

@media (prefers-reduced-motion: no-preference) {
  .analysing {
    animation: analysing 700ms ease-in-out infinite alternate;
  }
}

@keyframes analysing {
  to {
    opacity: 0.35;
    transform: scale(0.8);
  }
}
</style>
