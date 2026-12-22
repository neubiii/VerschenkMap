<script setup lang="ts">
import { computed } from 'vue'
import { BookmarkXIcon, ClockIcon, SignpostIcon } from '@lucide/vue'
import { postingAge, previewTitle } from './postingPreview'
import type { SavedPosting } from './savedPostings'

const props = defineProps<{
  entry: SavedPosting
  removing: boolean
  removalError?: string
}>()

const emit = defineEmits<{
  // With the button that opened the dialog, focused again when it closes.
  open: [opener: HTMLElement | undefined]
  remove: []
}>()

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

const photo = computed(() => {
  if (props.entry.status !== 'listed') return undefined
  const { posting } = props.entry
  return posting.groupPhotoUrl ?? posting.items.find((item) => item.photoUrl)?.photoUrl
})

const name = computed(() =>
  props.entry.status === 'listed'
    ? `“${previewTitle(props.entry.posting)}”`
    : 'posting that’s no longer available',
)

function open(event: MouseEvent) {
  emit('open', event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined)
}
</script>

<template>
  <li class="panel saved-card" :data-saved="entry.id">
    <template v-if="entry.status === 'listed'">
      <img v-if="photo" class="saved-photo" :src="photo" alt="" loading="lazy" decoding="async" />
      <h2 class="saved-title">
        <button class="saved-open" type="button" @click="open">
          {{ previewTitle(entry.posting) }}
        </button>
      </h2>
      <p class="fact">
        <ClockIcon :size="16" aria-hidden="true" />
        Posted {{ postingAge(entry.posting.createdAt) }}
      </p>
      <p v-if="entry.posting.pickupAddress" class="fact">
        <SignpostIcon :size="16" aria-hidden="true" />
        Pickup: {{ entry.posting.pickupAddress }}
      </p>
    </template>
    <template v-else>
      <h2 class="saved-title">No longer available</h2>
      <p class="hint">
        This posting isn’t listed anymore, so its details aren’t shown. Saved
        {{ dateFormat.format(entry.savedAt) }}.
      </p>
    </template>

    <button
      class="button saved-remove"
      type="button"
      :aria-disabled="removing"
      @click="emit('remove')"
    >
      <BookmarkXIcon :size="18" aria-hidden="true" />
      {{ removing ? 'Removing…' : 'Remove' }}
      <span class="visually-hidden">: {{ name }}</span>
    </button>
    <p v-if="removalError" class="field-error" role="alert">{{ removalError }}</p>
  </li>
</template>

<style scoped>
.saved-card {
  position: relative;
  display: grid;
  gap: 0.5rem;
  justify-items: start;
}

/* A fixed shape, so the card has its final size before the photo loads. */
.saved-photo {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  max-height: 18rem;
  object-fit: contain;
  background: var(--color-sidebar);
  border-radius: 0.5rem;
}

.saved-title {
  margin: 0;
  font-size: 1.0625rem;
  line-height: 1.3;
}

.saved-open {
  padding: 0;
  font: inherit;
  color: inherit;
  text-align: start;
  cursor: pointer;
  background: none;
  border: 0;
}

/* Stretches the button over the card, so the whole card opens the dialog. The Remove button sits
   above it. */
.saved-open::after {
  position: absolute;
  inset: 0;
  content: '';
  border-radius: 0.75rem;
}

.saved-open:hover {
  text-decoration: underline;
}

.saved-open:focus-visible {
  outline: none;
}

.saved-open:focus-visible::after {
  outline: 2px solid var(--color-ink);
  outline-offset: 2px;
}

.fact {
  display: flex;
  gap: 0.375rem;
  align-items: flex-start;
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-muted);
  overflow-wrap: anywhere;
}

/* Aligns the icon with the first line of text. */
.fact svg {
  flex-shrink: 0;
  margin-top: 0.1875rem;
}

.saved-remove {
  position: relative;
  z-index: 1;
}

.button[aria-disabled='true'] {
  cursor: progress;
}
</style>
