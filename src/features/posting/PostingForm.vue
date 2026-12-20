<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { PlusIcon, Trash2Icon } from '@lucide/vue'
import ItemSuggestions from './ItemSuggestions.vue'
import type { ItemSuggestion } from './itemSuggestions'
import PhotoInput from './PhotoInput.vue'
import {
  createDraftItem,
  DESCRIPTION_MAX_LENGTH,
  hasTitle,
  MAX_ITEMS,
  PHOTO_APPROACH_LABELS,
  TITLE_MAX_LENGTH,
  type DraftItem,
  type PhotoApproach,
} from './postingDraft'

const props = defineProps<{
  approach: PhotoApproach
}>()

const emit = defineEmits<{
  changeApproach: []
  next: []
}>()

const items = defineModel<DraftItem[]>('items', { required: true })
const groupPhoto = defineModel<File>('groupPhoto')
const showIdentity = defineModel<boolean>('showIdentity', { required: true })

// Missing titles are only flagged after trying to continue, not while the user is still typing.
const triedReview = ref(false)

// Suggestions never replace anything entered, including photos kept from the other approach.
const draftIsEmpty = computed(() =>
  items.value.every((item) => !item.title.trim() && !item.description.trim() && !item.photo),
)

const titleId = (item: DraftItem) => `item-title-${item.id}`
const titleErrorId = (item: DraftItem) => `item-title-error-${item.id}`
const descriptionId = (item: DraftItem) => `item-description-${item.id}`

function titleInvalid(item: DraftItem) {
  return triedReview.value && !hasTitle(item)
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
  const suggested = suggestions.map(({ title, description }) => ({
    ...createDraftItem(),
    title,
    description,
  }))
  items.value = suggested
  await nextTick()
  // Only when focus went with the removed suggest button, so focus moved elsewhere stays there.
  if (!document.activeElement || document.activeElement === document.body) {
    focusTitle(suggested[0])
  }
}

function next() {
  triedReview.value = true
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
    <div class="panel approach">
      <p class="approach-text">
        <span class="hint">Photos</span>
        {{ PHOTO_APPROACH_LABELS[approach] }}
      </p>
      <button class="button" type="button" @click="emit('changeApproach')">
        Change<span class="visually-hidden"> how you add photos</span>
      </button>
    </div>

    <section v-if="approach === 'group'" class="panel" aria-labelledby="group-photo-heading">
      <h2 id="group-photo-heading" class="panel-title">
        Group photo <span class="optional">(optional)</span>
      </h2>
      <p class="hint">One photo that shows all the items below, as JPEG, PNG or WebP.</p>
      <PhotoInput v-model="groupPhoto" class="group-photo" photo-of="all items" />

      <ItemSuggestions
        v-if="groupPhoto"
        :photo="groupPhoto"
        :draft-is-empty="draftIsEmpty"
        @suggested="applySuggestions"
      />
    </section>

    <section class="panel" aria-labelledby="items-heading">
      <h2 id="items-heading" class="panel-title">Items</h2>
      <p class="hint">
        {{
          approach === 'group'
            ? 'List each object in the photo as its own item.'
            : 'Add each object you’re leaving out as its own item.'
        }}
      </p>

      <ol class="item-list">
        <li v-for="(item, index) in items" :key="item.id">
          <fieldset class="item">
            <legend class="item-legend">Item {{ index + 1 }}</legend>

            <label class="field-label" :for="titleId(item)">Title</label>
            <input
              :id="titleId(item)"
              v-model="item.title"
              class="field-input"
              type="text"
              autocomplete="off"
              :maxlength="TITLE_MAX_LENGTH"
              :aria-invalid="titleInvalid(item)"
              :aria-describedby="titleInvalid(item) ? titleErrorId(item) : undefined"
            />
            <p v-if="titleInvalid(item)" :id="titleErrorId(item)" class="field-error">
              Enter a title for this item.
            </p>

            <label class="field-label" :for="descriptionId(item)">
              Description <span class="optional">(optional)</span>
            </label>
            <textarea
              :id="descriptionId(item)"
              v-model="item.description"
              class="field-input"
              rows="2"
              :maxlength="DESCRIPTION_MAX_LENGTH"
            ></textarea>

            <template v-if="approach === 'individual'">
              <!-- Not a <label>: the photo controls are several buttons, each named for this
                item. -->
              <p class="field-label">Photo <span class="optional">(optional)</span></p>
              <PhotoInput v-model="item.photo" :photo-of="`item ${index + 1}`" />
            </template>

            <button
              v-if="items.length > 1"
              class="button remove-item"
              type="button"
              @click="removeItem(index)"
            >
              <Trash2Icon :size="16" aria-hidden="true" />
              Remove<span class="visually-hidden"> item {{ index + 1 }}</span>
            </button>
          </fieldset>
        </li>
      </ol>

      <button v-if="items.length < MAX_ITEMS" class="button" type="button" @click="addItem">
        <PlusIcon :size="18" aria-hidden="true" />
        Add another item
      </button>
      <p v-else class="hint">A posting can have up to {{ MAX_ITEMS }} items.</p>
    </section>

    <div class="panel">
      <fieldset class="identity">
        <legend class="panel-title">Your name</legend>
        <label class="choice">
          <input v-model="showIdentity" type="radio" name="identity" :value="false" />
          <span>
            <span class="choice-label">Stay anonymous</span>
            <span class="hint">Viewers won’t see who posted these items.</span>
          </span>
        </label>
        <label class="choice">
          <input v-model="showIdentity" type="radio" name="identity" :value="true" />
          <span>
            <span class="choice-label">Show my name</span>
            <span class="hint">
              Viewers will see your display name. If you haven’t added one yet, you can before
              publishing.
            </span>
          </span>
        </label>
      </fieldset>
    </div>

    <div class="form-actions">
      <button class="button button-primary" type="submit">Next: pickup location</button>
    </div>
  </form>
</template>

<style scoped>
.posting-form {
  display: grid;
  gap: 1rem;
}

.approach {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
  padding-block: 0.625rem;
}

.approach-text {
  margin: 0;
  font-weight: 600;
}

.group-photo {
  margin-top: 0.75rem;
}

.identity {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.item-list {
  display: grid;
  gap: 0.75rem;
  margin: 0.75rem 0 1rem;
  padding: 0;
  list-style: none;
}

.item {
  display: grid;
  min-width: 0;
  margin: 0;
  padding: 0.75rem 1rem 1rem;
  background: var(--color-sidebar);
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
}

.item-legend {
  padding: 0 0.25rem;
  font-weight: 700;
}

.remove-item {
  justify-self: end;
  margin-top: 0.75rem;
  font-size: 0.875rem;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
}

@media (width < 48rem) {
  .item {
    padding: 0.625rem 0.75rem 0.875rem;
  }

  .form-actions .button {
    width: 100%;
  }
}
</style>
