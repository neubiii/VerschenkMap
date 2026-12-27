<script setup lang="ts">
import { ref, useId } from 'vue'
import { CameraIcon, ImageIcon, ImagePlusIcon, XIcon } from '@lucide/vue'
import PhotoPreview from './PhotoPreview.vue'
import { isAcceptedPhoto, PHOTO_MAX_BYTES, PHOTO_TYPES } from './postingDraft'

defineProps<{
  // Completes the controls' accessible names, e.g. "Choose photo of item 2".
  photoOf: string
}>()

const photo = defineModel<File>()

const id = useId()
const chooseId = `${id}-choose`
const cameraId = `${id}-camera`
const errorId = `${id}-error`
const accept = PHOTO_TYPES.join(',')
const error = ref('')

function pick(event: Event) {
  const input = event.currentTarget
  if (!(input instanceof HTMLInputElement)) return
  const file = input.files?.[0]
  if (!file) return
  // Cleared so that choosing the same file again, for example after removing it, fires `change`.
  input.value = ''
  if (!isAcceptedPhoto(file)) {
    error.value = 'This file type isn’t supported. Choose a JPEG, PNG or WebP photo.'
    return
  }
  if (file.size > PHOTO_MAX_BYTES) {
    error.value = 'This photo is larger than 5 MB. Choose a smaller one.'
    return
  }
  error.value = ''
  photo.value = file
}

// The remove button disappears, so focus moves to the input that adds a photo again.
function remove() {
  photo.value = undefined
  error.value = ''
  document.getElementById(chooseId)?.focus()
}
</script>

<template>
  <div class="photo-input">
    <PhotoPreview v-if="photo" :file="photo" :alt="`Preview of the photo of ${photoOf}`" />
    <label v-else class="photo-empty" :for="chooseId">
      <ImageIcon :size="28" aria-hidden="true" />
    </label>

    <div class="photo-actions">
      <!-- The inputs are visually hidden but still focusable; their labels are the visible
        buttons. -->
      <input
        :id="chooseId"
        class="visually-hidden"
        type="file"
        :accept="accept"
        :aria-describedby="error ? errorId : undefined"
        @change="pick"
      />
      <label class="button" :for="chooseId">
        <ImagePlusIcon :size="18" aria-hidden="true" />
        {{ photo ? 'Replace photo' : 'Choose photo' }}
        <span class="visually-hidden"> of {{ photoOf }}</span>
      </label>

      <!-- `capture` opens the rear camera directly. Desktop browsers ignore it, so the button is
        shown only on touch screens, where it isn't a duplicate of "Choose photo". -->
      <span class="camera-action">
        <input
          :id="cameraId"
          class="visually-hidden"
          type="file"
          :accept="accept"
          capture="environment"
          :aria-describedby="error ? errorId : undefined"
          @change="pick"
        />
        <label class="button" :for="cameraId">
          <CameraIcon :size="18" aria-hidden="true" />
          Take photo
          <span class="visually-hidden"> of {{ photoOf }}</span>
        </label>
      </span>

      <button v-if="photo" class="button" type="button" @click="remove">
        <XIcon :size="18" aria-hidden="true" />
        Remove photo
        <span class="visually-hidden"> of {{ photoOf }}</span>
      </button>
    </div>

    <p v-if="error" :id="errorId" class="field-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.photo-input {
  display: grid;
  gap: 0.75rem;
}

.photo-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

/* The inputs are hidden, so their focus ring is drawn on the label that acts as their button. */
input:focus-visible + .button {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

.photo-empty {
  display: grid;
  place-items: center;
  height: 9rem;
  color: var(--color-muted);
  cursor: pointer;
  background: var(--color-subtle);
  border: 1px dashed var(--color-field-line);
  border-radius: var(--radius-control);
  transition:
    color var(--transition),
    background-color var(--transition);
}

.photo-empty:hover {
  color: var(--color-ink);
  background: var(--color-accent-soft);
}

.photo-actions .button {
  padding-inline: 1rem;
  font-size: 0.875rem;
}

.camera-action {
  display: none;
}

@media (pointer: coarse) {
  .camera-action {
    display: contents;
  }
}
</style>
