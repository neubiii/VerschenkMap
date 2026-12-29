<script setup lang="ts">
import { ref } from 'vue'
import { ArrowRightIcon } from '@lucide/vue'
import ExitEditing from './ExitEditing.vue'
import ItemFields from './ItemFields.vue'
import PhotoPreview from './PhotoPreview.vue'
import { hasTitle, type PhotoApproach } from './postingDraft'
import type { EditedItem } from './postingEdit'

defineProps<{
  // Undefined when the posting has no photos.
  approach?: PhotoApproach
  groupPhoto?: string
}>()

const emit = defineEmits<{ next: [] }>()

const items = defineModel<EditedItem[]>('items', { required: true })

const triedNext = ref(false)

const titleId = (item: EditedItem) => `item-title-${item.id}`

function next() {
  triedNext.value = true
  const untitled = items.value.find((item) => !hasTitle(item))
  if (untitled) document.getElementById(titleId(untitled))?.focus()
  else emit('next')
}
</script>

<template>
  <form class="items-form" novalidate @submit.prevent="next">
    <p class="hint">
      Change titles and descriptions. Photos can’t be changed, and items can’t be added or removed.
    </p>

    <div class="item-grid">
      <div v-if="groupPhoto" class="item-card" role="group" aria-label="Group photo">
        <span class="item-tag on-photo" aria-hidden="true">Group photo</span>
        <PhotoPreview class="photo" :photo="groupPhoto" alt="Your photo of all items" />
      </div>
      <div
        v-for="(item, index) in items"
        :key="item.id"
        class="item-card"
        role="group"
        :aria-label="`Item ${index + 1}`"
      >
        <span :class="['item-tag', { 'on-photo': approach === 'individual' }]" aria-hidden="true"
          >Item {{ index + 1 }}</span
        >
        <PhotoPreview
          v-if="approach === 'individual'"
          class="photo"
          :photo="item.photo"
          :alt="`Your photo of item ${index + 1}`"
        />

        <div v-if="item.taken" class="taken">
          <h2 class="taken-title">{{ item.title }}</h2>
          <p v-if="item.description" class="taken-description">{{ item.description }}</p>
          <p class="hint">Taken items can’t be edited.</p>
        </div>
        <ItemFields
          v-else
          v-model:title="item.title"
          v-model:description="item.description"
          :title-id="titleId(item)"
          :title-invalid="triedNext && !hasTitle(item)"
        />
      </div>
    </div>

    <div class="step-actions">
      <ExitEditing />
      <button class="button button-primary" type="submit">
        Next: pickup
        <ArrowRightIcon :size="18" aria-hidden="true" />
      </button>
    </div>
  </form>
</template>

<style scoped>
.items-form {
  display: grid;
  gap: 1rem;
}

.photo {
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: var(--radius-tile);
}

.taken {
  min-width: 0;
  padding: 0.5rem 0.375rem 0.375rem;
}

.taken-title {
  margin: 0;
  font-size: 1rem;
  overflow-wrap: anywhere;
}

/* Keeps the line breaks the poster typed. */
.taken-description {
  margin: 0.125rem 0 0.5rem;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

@media (width < 36rem) {
  .photo {
    aspect-ratio: 2;
  }
}
</style>
