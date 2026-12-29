<script setup lang="ts">
import { ref, useId } from 'vue'
import { CameraIcon, ImagePlusIcon, RefreshCwIcon, Trash2Icon } from '@lucide/vue'
import PhotoPreview from './PhotoPreview.vue'
import { isAcceptedPhoto, PHOTO_MAX_BYTES, PHOTO_TYPES } from './postingDraft'

defineProps<{
  // Completes the controls' accessible names, e.g. "Add photo of item 2".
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
    <div :class="['frame', { empty: !photo }]">
      <PhotoPreview
        v-if="photo"
        class="preview appear"
        :photo="photo"
        :alt="`Preview of the photo of ${photoOf}`"
      />

      <div class="photo-actions">
        <!-- The inputs are visually hidden but still focusable; their labels are the visible
          controls. -->
        <input
          :id="chooseId"
          class="visually-hidden"
          type="file"
          :accept="accept"
          :aria-describedby="error ? errorId : undefined"
          @change="pick"
        />
        <label
          :class="photo ? 'icon-button compact' : 'add-photo'"
          :for="chooseId"
          :title="photo ? 'Replace photo' : undefined"
        >
          <component
            :is="photo ? RefreshCwIcon : ImagePlusIcon"
            :size="photo ? 16 : 26"
            aria-hidden="true"
          />
          <span :class="{ 'visually-hidden': photo }">
            {{ photo ? 'Replace' : 'Add' }} photo<span class="visually-hidden">
              of {{ photoOf }}</span
            >
          </span>
        </label>

        <!-- `capture` opens the rear camera directly. Desktop browsers ignore it, so the button is
          shown only on touch screens, where it isn't a duplicate of the file picker. -->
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
          <label :class="photo ? 'icon-button compact' : 'button'" :for="cameraId">
            <CameraIcon :size="photo ? 16 : 18" aria-hidden="true" />
            <span :class="{ 'visually-hidden': photo }">
              Take photo<span class="visually-hidden"> of {{ photoOf }}</span>
            </span>
          </label>
        </span>

        <button
          v-if="photo"
          class="icon-button compact danger"
          type="button"
          :aria-label="`Remove photo of ${photoOf}`"
          title="Remove photo"
          @click="remove"
        >
          <Trash2Icon :size="16" aria-hidden="true" />
        </button>
      </div>
    </div>

    <p v-if="error" :id="errorId" class="field-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
/* The same size with and without a photo, so adding one moves nothing. */
.frame {
  position: relative;
  display: grid;
  align-items: end;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  background: var(--color-subtle);
  border-radius: var(--radius-tile);
}

.frame.empty {
  border: 1px dashed var(--color-field-line);
}

.frame .preview {
  position: absolute;
  inset: 0;
  height: 100%;
  max-height: none;
  border-radius: 0;
}

.photo-actions {
  display: flex;
  gap: 0.75rem;
  justify-content: flex-end;
  padding: 0.5rem;
}

.frame:not(.empty) .photo-actions {
  position: relative;
}

.frame.empty .photo-actions {
  justify-content: center;
}

.photo-actions .button {
  gap: 0.375rem;
  padding-inline: 0.75rem;
  font-size: 0.875rem;
}

.photo-actions .icon-button {
  border: 1px solid var(--color-line);
}

.add-photo {
  position: absolute;
  inset: 0;
  display: grid;
  gap: 0.375rem;
  align-content: center;
  justify-items: center;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  border-radius: inherit;
  transition: background-color var(--transition);
}

@media (hover: hover) {
  .add-photo:hover {
    background: var(--color-accent-soft);
  }
}

/* The inputs are hidden, so their focus ring is drawn on the label that acts as their button. */
input:focus-visible + label {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

input:focus-visible + .add-photo {
  outline-offset: -4px;
}

.camera-action {
  display: none;
}

@media (pointer: coarse) {
  .camera-action {
    display: contents;
  }

  /* Above the label that fills the frame, whose content makes room for it. */
  .frame.empty .camera-action .button {
    z-index: 1;
  }

  .add-photo {
    padding-bottom: 3rem;
  }
}

@media (width < 36rem) {
  .frame {
    aspect-ratio: 2;
  }
}
</style>
