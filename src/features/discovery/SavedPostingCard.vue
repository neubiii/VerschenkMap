<script setup lang="ts">
import { computed } from 'vue'
import { BookmarkXIcon } from '@lucide/vue'
import PostingCard from './PostingCard.vue'
import { postingTitle } from './postingText'
import type { SavedPosting } from './savedPostings'

const props = defineProps<{
  entry: SavedPosting
  removing: boolean
  removalError?: string
}>()

const emit = defineEmits<{
  // With the button that opened the dialog, focused again when it closes.
  open: [opener: HTMLElement]
  remove: []
}>()

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

const photo = computed(() => {
  if (props.entry.status !== 'listed') return undefined
  const { posting } = props.entry
  return posting.groupPhotoUrl ?? posting.items.find((item) => item.photoUrl)?.photoUrl
})
</script>

<template>
  <li class="saved" :data-saved="entry.id">
    <PostingCard
      v-if="entry.status === 'listed'"
      :posting="entry.posting"
      :place="entry.posting.pickupAddress"
      :photo-url="photo"
      @open="emit('open', $event)"
    >
      <template #corner>
        <button
          class="icon-button compact danger"
          type="button"
          title="Remove from Saved items"
          :aria-label="`${removing ? 'Removing' : 'Remove'} “${postingTitle(entry.posting)}” from Saved items`"
          :aria-disabled="removing || undefined"
          @click="emit('remove')"
        >
          <BookmarkXIcon :size="16" aria-hidden="true" />
        </button>
      </template>
    </PostingCard>
    <div v-else class="gone">
      <h2 class="gone-title">No longer available</h2>
      <p class="hint">
        This posting isn’t listed anymore, so its details aren’t shown. Saved
        {{ dateFormat.format(entry.savedAt) }}.
      </p>
      <button
        class="button danger gone-remove"
        type="button"
        :aria-disabled="removing || undefined"
        @click="emit('remove')"
      >
        <BookmarkXIcon :size="18" aria-hidden="true" />
        {{ removing ? 'Removing…' : 'Remove' }}
        <span class="visually-hidden">: posting that’s no longer available</span>
      </button>
    </div>
    <p v-if="removalError" class="field-error" role="alert">{{ removalError }}</p>
  </li>
</template>

<style scoped>
.saved {
  display: flex;
  flex-direction: column;
}

.saved > :first-child {
  flex: 1;
}

.gone {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  align-items: flex-start;
  padding: 1.25rem;
  border: 1px dashed var(--color-muted);
  border-radius: var(--radius-container);
}

.gone-title {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.2;
  letter-spacing: -0.02em;
}

.gone-remove {
  margin-top: auto;
}
</style>
