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
    <label class="radius-label" for="discovery-radius">Radius</label>
    <select id="discovery-radius" v-model="radius" class="radius-select">
      <option v-for="option in DISCOVERY_RADIUS_OPTIONS" :key="option" :value="option">
        {{ option / 1000 }} km
      </option>
    </select>
    <output class="posting-count" for="item-search discovery-radius">{{ countLabel() }}</output>

    <div class="zoom" role="group" aria-label="Map zoom">
      <!-- aria-disabled rather than disabled, so a button keeps focus when it reaches the limit. -->
      <button
        class="zoom-button"
        type="button"
        aria-label="Zoom out"
        :aria-disabled="!canZoomOut"
        @click="emit('zoomOut')"
      >
        <MinusIcon :size="18" aria-hidden="true" />
      </button>
      <button
        class="zoom-button"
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

.radius-select {
  flex-shrink: 0;
  min-height: 2.75rem;
  padding: 0.5rem 0.625rem;
  font: inherit;
  color: var(--color-ink);
  cursor: pointer;
  background: var(--color-surface);
  border: 1px solid var(--color-field-line);
  border-radius: var(--radius-control);
}

.radius-select:focus-visible,
.zoom-button:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

/* Wraps inside the controls' height, so a new count never resizes the map. */
.posting-count {
  min-width: 0;
  font-size: 0.9375rem;
  line-height: 1.2;
  color: var(--color-muted);
}

.zoom {
  display: flex;
  flex-shrink: 0;
  gap: 0.25rem;
  margin-left: auto;
}

.zoom-button {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  padding: 0;
  color: var(--color-ink);
  cursor: pointer;
  background: var(--color-subtle);
  border: 0;
  border-radius: var(--radius-control);
  transition: background-color var(--transition);
}

.zoom-button:not([aria-disabled='true']):hover {
  background: var(--color-accent);
}

.zoom-button[aria-disabled='true'] {
  color: var(--color-disabled);
  cursor: default;
}

@media (width < 48rem) {
  .toolbar {
    gap: 0.375rem;
    padding: 0.375rem max(0.75rem, env(safe-area-inset-right)) 0.375rem
      max(0.75rem, env(safe-area-inset-left));
  }

  .radius-select {
    padding-inline: 0.375rem;
  }

  .posting-count {
    font-size: 0.8125rem;
  }
}
</style>
