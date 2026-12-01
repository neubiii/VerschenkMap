<script setup lang="ts">
import { MapIcon, MapPinIcon, SquarePlusIcon, UserRoundIcon } from '@lucide/vue'
</script>

<template>
  <div class="sidebar">
    <p class="brand">
      <span class="brand-mark">
        <MapPinIcon :size="20" aria-hidden="true" />
      </span>
      <span class="brand-name">VerschenkMap</span>
    </p>

    <nav class="sidebar-nav" aria-label="Main">
      <ul class="nav-list">
        <li>
          <RouterLink class="nav-item" :to="{ name: 'explore' }">
            <MapIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">Explore</span>
          </RouterLink>
        </li>
        <li>
          <RouterLink class="nav-item" :to="{ name: 'post' }">
            <SquarePlusIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">Post</span>
          </RouterLink>
        </li>
      </ul>

      <ul class="nav-list nav-list-end">
        <li>
          <button class="nav-item" type="button" disabled>
            <UserRoundIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">Profile</span>
          </button>
        </li>
      </ul>
    </nav>
  </div>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  padding: 1rem 0.75rem calc(1rem + env(safe-area-inset-bottom))
    calc(0.75rem + env(safe-area-inset-left));
  overflow-y: auto;
  background: var(--color-sidebar);
  border-right: 1px solid var(--color-line);
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  margin: 0;
  padding: 0.25rem 0.5rem;
  font-size: 1.125rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.brand-mark {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  background: var(--color-accent);
  border-radius: 0.5rem;
  transform: rotate(-4deg);
}

.sidebar-nav {
  display: flex;
  flex: 1;
  flex-direction: column;
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.nav-list-end {
  margin-top: auto;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  font: inherit;
  color: inherit;
  text-align: left;
  background: none;
  text-decoration: none;
  border: 0;
  border-radius: 0.5rem;
}

.nav-item:any-link:not([aria-current='page']):hover {
  background: rgb(255 255 255 / 0.6);
}

/* RouterLink sets aria-current on the link to the current view. */
.nav-item[aria-current='page'] {
  font-weight: 600;
  background: var(--color-surface);
  box-shadow: inset 3px 0 0 var(--color-ink);
}

.nav-item:disabled {
  color: var(--color-muted);
  cursor: not-allowed;
}

.nav-icon {
  flex-shrink: 0;
}

@media (width < 48rem) {
  .sidebar {
    padding: 0.25rem max(0.5rem, env(safe-area-inset-right))
      calc(0.25rem + env(safe-area-inset-bottom)) max(0.5rem, env(safe-area-inset-left));
    overflow: visible;
    border-top: 1px solid var(--color-line);
    border-right: 0;
  }

  .brand {
    display: none;
  }

  .sidebar-nav {
    flex-direction: row;
  }

  .nav-list {
    flex: 2;
    flex-direction: row;
  }

  .nav-list > li {
    flex: 1;
  }

  .nav-list-end {
    flex: 1;
    margin-top: 0;
  }

  .nav-item {
    flex-direction: column;
    justify-content: center;
    gap: 0.125rem;
    min-height: 3.5rem;
    padding: 0.375rem 0.25rem;
    font-size: 0.8125rem;
    text-align: center;
  }

  .nav-item[aria-current='page'] {
    box-shadow: inset 0 -3px 0 var(--color-ink);
  }
}
</style>
