<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowRightIcon } from '@lucide/vue'
import GroupPhotoCard from './GroupPhotoCard.vue'
import ItemFields from './ItemFields.vue'
import type { ItemSuggestion } from './itemSuggestions'
import PhotoInput from './PhotoInput.vue'
import PhotoPreview from './PhotoPreview.vue'
import { hasTitle, type PhotoApproach } from './postingDraft'
import type { EditedItem } from './postingEdit'

defineProps<{
  approach?: PhotoApproach
  groupPhoto?: string
  groupPhotoReplaceable: boolean
}>()

const emit = defineEmits<{ next: [] }>()

const items = defineModel<EditedItem[]>('items', { required: true })
const newGroupPhoto = defineModel<File>('newGroupPhoto')

const triedNext = ref(false)
// A report belongs to the item it was made for, so suggestions leave that item alone.
const fillableItems = computed(() => items.value.filter((item) => !item.reported))

const cardId = (item: EditedItem) => `item-${item.id}`
const titleId = (item: EditedItem) => `item-title-${item.id}`

async function applySuggestions(suggestions: ItemSuggestion[], photo: File) {
  if (newGroupPhoto.value !== photo) return
  const filled = fillableItems.value
  filled.forEach((item, index) => {
    const suggestion = suggestions[index]
    if (!suggestion) return
    item.title = suggestion.title
    item.description = suggestion.description
  })
  await nextTick()
  const [first] = filled
  const card = first && document.getElementById(cardId(first))
  if (!document.activeElement || document.activeElement === document.body) {
    card?.focus({ preventScroll: true })
  }
  card?.scrollIntoView({ block: 'nearest' })
}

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
      Change titles and descriptions, or replace photos. Photos and items can’t be added or removed.
    </p>

    <div class="item-grid">
      <GroupPhotoCard
        v-if="groupPhoto && groupPhotoReplaceable"
        v-model="newGroupPhoto"
        :stored-photo="groupPhoto"
        :existing-items="fillableItems"
        :reported-count="items.length - fillableItems.length"
        @suggested="applySuggestions"
      />
      <div v-else-if="groupPhoto" class="item-card" role="group" aria-label="Group photo">
        <span class="item-tag on-photo" aria-hidden="true">Group photo</span>
        <PhotoPreview class="photo" :photo="groupPhoto" alt="Your photo of all items" />
        <p class="hint photo-hint">
          This photo can’t be replaced, because an item is already taken.
        </p>
      </div>
      <div
        v-for="(item, index) in items"
        :key="item.id"
        :id="cardId(item)"
        class="item-card"
        role="group"
        tabindex="-1"
        :aria-label="`Item ${index + 1}`"
      >
        <span :class="['item-tag', { 'on-photo': approach === 'individual' }]" aria-hidden="true"
          >Item {{ index + 1 }}</span
        >
        <PhotoInput
          v-if="item.photo && !item.taken"
          v-model="item.newPhoto"
          :photo-of="`item ${index + 1}`"
          :stored-photo="item.photo"
        />
        <PhotoPreview
          v-else-if="approach === 'individual'"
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

.photo-hint {
  padding: 0.375rem;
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
