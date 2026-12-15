<script setup lang="ts">
import { SearchIcon } from '@lucide/vue'
import {
  DISCOVERY_RADIUS_OPTIONS,
  type DiscoveryRadius,
} from '@/features/discovery/discoveryRadius'

defineProps<{
  // Undefined while the map shows no result: loading, failed or not configured.
  postingCount?: number
}>()

const radius = defineModel<DiscoveryRadius>('radius', { required: true })
const search = defineModel<string>('search', { required: true })

function formatRadius(meters: DiscoveryRadius) {
  return `${meters / 1000} km`
}
</script>

<template>
  <header class="header">
    <div class="search" role="search">
      <label class="visually-hidden" for="item-search">Search free items</label>
      <SearchIcon class="search-icon" :size="18" aria-hidden="true" />
      <input
        id="item-search"
        v-model="search"
        class="search-input"
        type="search"
        placeholder="Search free items"
      />
      <label class="visually-hidden" for="discovery-radius">Distance</label>
      <select id="discovery-radius" v-model="radius" class="distance-select">
        <option v-for="option in DISCOVERY_RADIUS_OPTIONS" :key="option" :value="option">
          {{ formatRadius(option) }}
        </option>
      </select>
      <output
        v-if="postingCount !== undefined"
        class="posting-count"
        for="item-search discovery-radius"
      >
        {{ postingCount }} {{ postingCount === 1 ? 'posting' : 'postings' }}
      </output>
    </div>
  </header>
</template>

<style scoped>
.header {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem 1.5rem;
  padding-right: calc(1.5rem + env(safe-area-inset-right));
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-line);
}

.search {
  position: relative;
  display: flex;
  flex: 1;
  gap: 0.5rem;
  max-width: 40rem;
}

.search-icon {
  position: absolute;
  top: 50%;
  left: 0.875rem;
  color: var(--color-muted);
  transform: translateY(-50%);
}

.search-input {
  flex: 1;
  min-width: 0;
  min-height: 2.75rem;
  padding: 0.5rem 1rem 0.5rem 2.5rem;
  font: inherit;
  color: var(--color-ink);
  background: var(--color-sidebar);
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
}

.search-input::placeholder {
  color: var(--color-muted);
  opacity: 1;
}

.distance-select {
  flex-shrink: 0;
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  font: inherit;
  color: var(--color-ink);
  background: var(--color-sidebar);
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
}

.posting-count {
  flex-shrink: 0;
  align-self: center;
  font-size: 0.875rem;
  color: var(--color-muted);
  white-space: nowrap;
}

@media (width < 48rem) {
  .header {
    padding: 0.5rem max(0.75rem, env(safe-area-inset-right)) 0.5rem
      max(0.75rem, env(safe-area-inset-left));
    border-top: 1px solid var(--color-line);
    border-bottom: 0;
  }

  /* Wraps to two short lines inside the existing row height instead of squeezing the search. */
  .posting-count {
    max-width: 4.25rem;
    font-size: 0.8125rem;
    line-height: 1.2;
    white-space: normal;
  }
}
</style>
