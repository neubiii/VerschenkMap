<script setup lang="ts">
import type { LatLngLiteral } from 'leaflet'
import { MapPinIcon, PencilIcon } from '@lucide/vue'
import PhotoPreview from './PhotoPreview.vue'
import { formatCoordinates, type DraftItem, type PhotoApproach } from './postingDraft'

defineProps<{
  approach: PhotoApproach
  items: DraftItem[]
  groupPhoto?: File
  pickupLocation: LatLngLiteral
  pickupAddress: string
  showIdentity: boolean
}>()

defineEmits<{
  edit: []
  editLocation: []
}>()
</script>

<template>
  <div class="review">
    <section v-if="approach === 'group'" class="panel" aria-labelledby="review-photo-heading">
      <h2 id="review-photo-heading" class="panel-title">Group photo</h2>
      <PhotoPreview v-if="groupPhoto" :file="groupPhoto" alt="Your photo of all items" />
      <p v-else class="hint">No photo added.</p>
    </section>

    <section class="panel" aria-labelledby="review-items-heading">
      <h2 id="review-items-heading" class="panel-title">
        {{ items.length }} {{ items.length === 1 ? 'item' : 'items' }}
      </h2>
      <ol class="review-items">
        <li v-for="item in items" :key="item.id" class="review-item">
          <!-- Each item's own photo; in the group approach every item is in the group photo. -->
          <template v-if="approach === 'individual'">
            <PhotoPreview
              v-if="item.photo"
              class="review-item-photo"
              :file="item.photo"
              :alt="`Your photo of ${item.title.trim()}`"
            />
            <p v-else class="review-item-photo no-photo hint">No photo</p>
          </template>
          <div class="review-item-text">
            <h3 class="review-item-title">{{ item.title.trim() }}</h3>
            <p v-if="item.description.trim()" class="review-item-description">
              {{ item.description.trim() }}
            </p>
            <p v-else class="hint">No description</p>
          </div>
        </li>
      </ol>
    </section>

    <section class="panel" aria-labelledby="review-location-heading">
      <h2 id="review-location-heading" class="panel-title">Pickup location</h2>
      <p v-if="pickupAddress.trim()" class="review-address">{{ pickupAddress.trim() }}</p>
      <p v-else class="review-address review-address-missing">
        No address added. Finders will see the pickup spot as a pin on the map.
      </p>
      <p class="hint">
        The map pin marks the exact spot ({{ formatCoordinates(pickupLocation) }}). The address is
        shown as written and isn’t checked against the pin.
      </p>
      <button class="button change-location" type="button" @click="$emit('editLocation')">
        <MapPinIcon :size="18" aria-hidden="true" />
        Change pickup location
      </button>
    </section>

    <section class="panel" aria-labelledby="review-identity-heading">
      <h2 id="review-identity-heading" class="panel-title">Your name</h2>
      <p class="review-identity">
        {{
          showIdentity
            ? 'Shown: viewers will see your name.'
            : 'Anonymous: viewers won’t see who posted these items.'
        }}
      </p>
    </section>

    <div class="review-actions">
      <p class="hint">
        Publishing isn’t available yet, so this draft can’t be seen by anyone else.
      </p>
      <button class="button" type="button" @click="$emit('edit')">
        <PencilIcon :size="18" aria-hidden="true" />
        Back to editing
      </button>
    </div>
  </div>
</template>

<style scoped>
.review {
  display: grid;
  gap: 1rem;
}

.review-items {
  display: grid;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.review-item {
  display: flex;
  gap: 0.875rem;
  align-items: flex-start;
}

.review-item + .review-item {
  padding-top: 0.75rem;
  border-top: 1px solid var(--color-line);
}

.review-item .review-item-photo {
  flex-shrink: 0;
  width: 6rem;
  height: 6rem;
  object-fit: cover;
}

.no-photo {
  display: grid;
  place-items: center;
  margin: 0;
  background: var(--color-sidebar);
  border-radius: 0.5rem;
}

.review-item-text {
  min-width: 0;
}

.review-item-title {
  margin: 0;
  font-size: 1rem;
  overflow-wrap: anywhere;
}

/* Keeps the line breaks the poster typed. */
.review-item-description {
  margin: 0.125rem 0 0;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.review-address {
  margin: 0.25rem 0 0.5rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.review-address-missing {
  font-weight: 400;
}

.review-identity {
  margin: 0;
}

.change-location {
  margin-top: 0.75rem;
}

.review-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
}

.review-actions .hint {
  flex: 1 1 16rem;
}

@media (width < 48rem) {
  .review-item .review-item-photo {
    width: 4.5rem;
    height: 4.5rem;
  }

  .review-actions .button {
    width: 100%;
  }
}
</style>
