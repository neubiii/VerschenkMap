<script setup lang="ts">
import { SearchIcon } from '@lucide/vue'
import AccountLink from '@/features/auth/AccountLink.vue'

const search = defineModel<string>('search', { required: true })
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
    </div>
    <div class="account">
      <AccountLink />
    </div>
  </header>
</template>

<style scoped>
.header {
  display: flex;
  gap: 1.5rem;
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem calc(0.5rem + env(safe-area-inset-right)) 0.5rem 0.5rem;
  background: var(--color-accent-light);
  border-bottom: 1px solid var(--color-line);
}

.search {
  position: relative;
  flex: 0 1 28rem;
  min-width: 12rem;
}

.search-icon {
  position: absolute;
  top: 50%;
  left: 0.75rem;
  color: var(--color-muted);
  pointer-events: none;
  transform: translateY(-50%);
}

.search-input {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem 0.5rem 2.5rem;
  font: inherit;
  color: var(--color-ink);
  background: var(--color-surface);
  border: 1px solid var(--color-field-line);
  border-radius: var(--radius-control);
}

.search-input::placeholder {
  color: var(--color-muted);
  opacity: 1;
}

.search-input:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 1px;
}

/* Keeps the bar's height while the session is restored. */
.account {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  max-width: 50%;
  min-height: 2.75rem;
  white-space: nowrap;
}

@media (width < 48rem) {
  .header {
    padding: 0.5rem max(0.75rem, env(safe-area-inset-right)) 0.5rem
      max(0.75rem, env(safe-area-inset-left));
    border-top: 1px solid var(--color-line);
    border-bottom: 0;
  }

  .search {
    flex: 1;
  }

  /* The bottom navigation's Profile tab leads to the account, or to signing in. */
  .account {
    display: none;
  }
}
</style>
