<script setup lang="ts">
import { SearchIcon } from '@lucide/vue'
</script>

<template>
  <header class="header">
    <div class="search" role="search">
      <label class="visually-hidden" for="item-search">Search free items</label>
      <SearchIcon class="search-icon" :size="18" aria-hidden="true" />
      <input
        id="item-search"
        class="search-input"
        type="search"
        placeholder="Search free items"
        disabled
      />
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
  flex: 1;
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
  width: 100%;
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

.search-input:disabled {
  cursor: not-allowed;
  opacity: 1;
}

@media (width < 48rem) {
  .header {
    padding: 0.5rem max(0.75rem, env(safe-area-inset-right)) 0.5rem
      max(0.75rem, env(safe-area-inset-left));
    border-top: 1px solid var(--color-line);
    border-bottom: 0;
  }
}
</style>
