<script setup lang="ts">
import { MinusIcon, PlusIcon } from '@lucide/vue'
import { DISCOVERY_RADIUS_OPTIONS, type DiscoveryRadius } from './discoveryRadius'

const props = defineProps<{
  // Undefined while the map shows no result: loading, failed or not configured.
  postingCount?: number
  searching: boolean
  canZoomIn: boolean
  canZoomOut: boolean
}>()

const emit = defineEmits<{
  zoomIn: []
  zoomOut: []
}>()

const radius = defineModel<DiscoveryRadius>('radius', { required: true })

function countLabel() {
  if (props.postingCount === undefined) return ''
  const noun = props.postingCount === 1 ? 'posting' : 'postings'
  return `${props.postingCount} ${props.searching ? 'matching ' : ''}${noun}`
}
</script>

<template>
  <div class="toolbar">
    <span id="radius-label" class="radius-label">Radius:</span>
    <div
      id="discovery-radius"
      class="radius-options"
      role="radiogroup"
      aria-labelledby="radius-label"
    >
      <label v-for="option in DISCOVERY_RADIUS_OPTIONS" :key="option" class="radius-option">
        <input
          v-model="radius"
          class="visually-hidden"
          type="radio"
          name="discovery-radius"
          :value="option"
        />
        {{ option / 1000 }} km
      </label>
    </div>
    <output class="posting-count" for="item-search discovery-radius">{{ countLabel() }}</output>

    <div class="zoom" role="group" aria-label="Map zoom">
      <!-- aria-disabled rather than disabled, so a button keeps focus when it reaches the limit. -->
      <button
        class="icon-button zoom-button"
        type="button"
        aria-label="Zoom out"
        :aria-disabled="!canZoomOut"
        @click="emit('zoomOut')"
      >
        <MinusIcon :size="18" aria-hidden="true" />
      </button>
      <button
        class="icon-button zoom-button"
        type="button"
        aria-label="Zoom in"
        :aria-disabled="!canZoomIn"
        @click="emit('zoomIn')"
      >
        <PlusIcon :size="18" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  gap: 0.625rem;
  align-items: center;
  padding: 0.375rem 0.375rem 0.375rem 0.75rem;
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-line);
}

.radius-label {
  font-size: 0.9375rem;
  font-weight: 600;
}

.radius-options {
  display: flex;
  flex-shrink: 0;
  gap: 0.25rem;
}

.radius-option {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 2rem;
  padding: 0 0.75rem;
  font-size: 0.875rem;
  white-space: nowrap;
  cursor: pointer;
  background: var(--color-accent-soft);
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  transition:
    background-color var(--transition),
    border-color var(--transition);
}

/* Extends the pill's touch target to the height of the other controls. */
.radius-option::after {
  position: absolute;
  inset: calc((2rem - var(--control-size)) / 2) 0;
  content: '';
}

.radius-option:hover,
.radius-option:has(:checked) {
  background: var(--color-accent-light);
}

.radius-option:has(:checked) {
  border-color: var(--color-black);
}

.radius-option:has(:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

/* Wraps inside the controls' height, so a new count never resizes the map. */
.posting-count {
  min-width: 0;
  font-size: 0.9375rem;
  line-height: 1.2;
  color: var(--color-muted);
}

.posting-count:not(:empty) {
  padding: 0.25rem 0 0.25rem 0.625rem;
  border-left: 1px solid var(--color-line);
}

.zoom {
  display: flex;
  flex-shrink: 0;
  gap: 0.25rem;
  margin-left: auto;
}

.zoom-button {
  --hover-color: var(--color-ink);
  --hover-background: var(--color-accent);

  background: var(--color-accent-light);
}

.zoom-button[aria-disabled='true'] {
  background: var(--color-subtle);
}

@media (width < 48rem) {
  .toolbar {
    gap: 0.375rem;
    padding: 0.375rem max(0.75rem, env(safe-area-inset-right)) 0.375rem
      max(0.75rem, env(safe-area-inset-left));
  }

  .radius-option {
    padding-inline: 0.5rem;
    font-size: 0.8125rem;
  }

  .posting-count {
    font-size: 0.8125rem;
  }

  .posting-count:not(:empty) {
    padding-left: 0.375rem;
  }
}

/* The radio group keeps its name for assistive tech. */
@media (width < 28rem) {
  .radius-label {
    display: none;
  }
}

@media (width < 22rem) {
  .radius-options {
    gap: 0.125rem;
  }

  .radius-option {
    padding-inline: 0.3125rem;
  }

  .posting-count:not(:empty) {
    padding-block: 0;
    font-size: 0.75rem;
  }
}
</style>
