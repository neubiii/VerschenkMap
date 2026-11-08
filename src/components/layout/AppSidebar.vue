<script setup lang="ts">
import { MapIcon, MapPinIcon, SquarePlusIcon, UserRoundIcon } from '@lucide/vue'
</script>

<template>
  <nav class="sidebar" aria-label="Main">
    <p class="brand">
      <span class="brand-mark">
        <MapPinIcon :size="20" aria-hidden="true" />
      </span>
      <span class="brand-name">VerschenkMap</span>
    </p>

    <ul class="nav-list">
      <li>
        <span class="nav-item" aria-current="page">
          <MapIcon class="nav-icon" :size="20" aria-hidden="true" />
          <span class="nav-label">Explore</span>
        </span>
      </li>
      <li>
        <button class="nav-item" type="button" disabled>
          <SquarePlusIcon class="nav-icon" :size="20" aria-hidden="true" />
          <span class="nav-label">Post</span>
        </button>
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
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  padding: 1rem 0.75rem;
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
  border: 0;
  border-radius: 0.5rem;
}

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
    padding: 0.75rem 0.375rem;
  }

  .brand {
    justify-content: center;
    padding: 0.25rem 0;
  }

  .brand-name {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .nav-item {
    flex-direction: column;
    gap: 0.125rem;
    padding: 0.5rem 0.25rem;
    font-size: 0.75rem;
    text-align: center;
  }

  .nav-item[aria-current='page'] {
    box-shadow: inset 0 -3px 0 var(--color-ink);
  }
}
</style>
