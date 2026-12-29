<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowLeftIcon, ArrowRightIcon, PlusIcon, Trash2Icon } from '@lucide/vue'
import GroupPhotoCard from './GroupPhotoCard.vue'
import ItemFields from './ItemFields.vue'
import type { ItemSuggestion } from './itemSuggestions'
import PhotoInput from './PhotoInput.vue'
import {
  createDraftItem,
  hasTitle,
  MAX_ITEMS,
  type DraftItem,
  type PhotoApproach,
} from './postingDraft'

const props = defineProps<{
  approach: PhotoApproach
}>()

const emit = defineEmits<{
  back: []
  next: []
}>()

const items = defineModel<DraftItem[]>('items', { required: true })
const groupPhoto = defineModel<File>('groupPhoto')

// Suggestions never replace anything entered, including photos kept from the other approach.
const draftIsEmpty = computed(() =>
  items.value.every((item) => !item.title.trim() && !item.description.trim() && !item.photo),
)

// Missing titles are only flagged after trying to continue, not while the user is still typing.
const triedNext = ref(false)

const cardId = (item: DraftItem) => `item-${item.id}`
const titleId = (item: DraftItem) => `item-title-${item.id}`

function titleInvalid(item: DraftItem) {
  return triedNext.value && !hasTitle(item)
}

function focusTitle(item: DraftItem | undefined) {
  if (item) document.getElementById(titleId(item))?.focus()
}

async function addItem() {
  const item = createDraftItem()
  items.value = [...items.value, item]
  await nextTick()
  focusTitle(item)
}

// The removed item's button disappears, so focus moves to the item now in its place, or to the
// new last item.
async function removeItem(index: number) {
  items.value = items.value.filter((_, i) => i !== index)
  await nextTick()
  focusTitle(items.value[Math.min(index, items.value.length - 1)])
}

async function applySuggestions(suggestions: ItemSuggestion[], photo: File) {
  if (props.approach !== 'group' || groupPhoto.value !== photo || !draftIsEmpty.value) return
  items.value = suggestions.map(({ title, description }) => ({
    ...createDraftItem(),
    title,
    description,
  }))
  await nextTick()
  const [first] = items.value
  const card = first && document.getElementById(cardId(first))
  // Focus went with the cancel button, unless it was moved elsewhere meanwhile.
  if (!document.activeElement || document.activeElement === document.body) {
    card?.focus({ preventScroll: true })
  }
  card?.scrollIntoView({ block: 'nearest' })
}

function next() {
  triedNext.value = true
  const untitled = items.value.find((item) => !hasTitle(item))
  if (untitled) {
    focusTitle(untitled)
    return
  }
  emit('next')
}
</script>

<template>
  <!-- novalidate: required titles are checked in next(), which also rejects whitespace-only
    titles and shows the error next to the field. -->
  <form class="posting-form" novalidate @submit.prevent="next">
    <p class="hint">List each object as its own item. Photos are optional.</p>

    <TransitionGroup tag="div" name="card" class="item-grid">
      <GroupPhotoCard
        v-if="approach === 'group'"
        key="group-photo"
        v-model="groupPhoto"
        :draft-is-empty="draftIsEmpty"
        @suggested="applySuggestions"
      />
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
          v-if="approach === 'individual'"
          v-model="item.photo"
          :photo-of="`item ${index + 1}`"
        />

        <ItemFields
          v-model:title="item.title"
          v-model:description="item.description"
          :title-id="titleId(item)"
          :title-invalid="titleInvalid(item)"
        />

        <button
          v-if="items.length > 1"
          class="button danger remove-item"
          type="button"
          @click="removeItem(index)"
        >
          <Trash2Icon :size="16" aria-hidden="true" />
          Remove<span class="visually-hidden"> item {{ index + 1 }}</span>
        </button>
      </div>
      <button
        v-if="items.length < MAX_ITEMS"
        key="add"
        class="add-item"
        type="button"
        @click="addItem"
      >
        <span class="add-icon"><PlusIcon :size="20" aria-hidden="true" /></span>
        Add item
      </button>
    </TransitionGroup>
    <p v-if="items.length >= MAX_ITEMS" class="hint">
      A posting can have up to {{ MAX_ITEMS }} items.
    </p>

    <div class="step-actions">
      <button class="button" type="button" @click="emit('back')">
        <ArrowLeftIcon :size="18" aria-hidden="true" />
        Back<span class="visually-hidden"> to photos</span>
      </button>
      <button class="button button-primary" type="submit">
        Next: pickup
        <ArrowRightIcon :size="18" aria-hidden="true" />
      </button>
    </div>
  </form>
</template>

<style scoped>
.posting-form {
  display: grid;
  gap: 1rem;
}

/* Focused only programmatically. */
.item-card:focus {
  outline: none;
}

.remove-item {
  align-self: flex-end;
  margin: auto 0.375rem 0.375rem;
  padding-inline: 0.75rem;
  font-size: 0.875rem;
}

.add-item {
  display: grid;
  gap: 0.5rem;
  align-content: center;
  justify-items: center;
  min-height: 9rem;
  font: inherit;
  font-weight: 600;
  color: var(--color-ink);
  cursor: pointer;
  background: transparent;
  border: 1px dashed var(--color-field-line);
  border-radius: var(--radius-container);
  transition:
    background-color var(--transition),
    border-color var(--transition),
    scale var(--transition);
}

.add-item:active {
  scale: var(--press-scale);
}

.add-icon {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  background: var(--color-accent);
  border-radius: 50%;
}

@media (hover: hover) {
  .add-item:hover {
    background: var(--color-accent-soft);
    border-color: var(--color-ink);
    scale: var(--hover-scale);
  }
}

@media (width < 36rem) {
  .add-item {
    grid-auto-flow: column;
    align-items: center;
    justify-content: center;
    min-height: 4.5rem;
  }
}

/* Out of the layout at once, so the other cards move straight to their new places. */
.card-leave-active {
  display: none;
}

@media (prefers-reduced-motion: no-preference) {
  .card-move,
  .card-enter-active {
    transition:
      opacity 220ms cubic-bezier(0.2, 0, 0, 1),
      transform 220ms cubic-bezier(0.2, 0, 0, 1);
  }

  .card-enter-from {
    opacity: 0;
    transform: scale(0.96);
  }
}
</style>
