<script setup lang="ts">
import { MinusIcon, PlusIcon } from '@lucide/vue'

defineProps<{
  canZoomIn: boolean
  canZoomOut: boolean
}>()

const emit = defineEmits<{
  zoomIn: []
  zoomOut: []
}>()
</script>

<template>
  <div class="zoom" role="group" aria-label="Map zoom">
    <!-- aria-disabled rather than disabled, so a button keeps focus when it reaches the limit. -->
    <button
      class="icon-button zoom-button"
      type="button"
      aria-label="Zoom out"
      :aria-disabled="!canZoomOut"
      @click="canZoomOut && emit('zoomOut')"
    >
      <MinusIcon :size="18" aria-hidden="true" />
    </button>
    <button
      class="icon-button zoom-button"
      type="button"
      aria-label="Zoom in"
      :aria-disabled="!canZoomIn"
      @click="canZoomIn && emit('zoomIn')"
    >
      <PlusIcon :size="18" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.zoom {
  display: flex;
  flex-shrink: 0;
  gap: 0.25rem;
}

.zoom-button {
  --hover-color: var(--color-ink);
  --hover-background: var(--color-accent);

  background: var(--color-accent-light);
}

.zoom-button[aria-disabled='true'] {
  background: var(--color-subtle);
}
</style>
