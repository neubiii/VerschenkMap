<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { BookmarkIcon, MapIcon, MapPinIcon, SquarePlusIcon, UserRoundIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import { unseenSaveAccount } from '@/features/discovery/unseenSave'

const { currentUser } = storeToRefs(useAuthStore())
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
        <li v-if="currentUser">
          <RouterLink class="nav-item" :to="{ name: 'saved' }">
            <BookmarkIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">
              Saved items
              <template v-if="unseenSaveAccount === currentUser.id">
                <span class="nav-dot" aria-hidden="true"></span>
                <span class="visually-hidden">(new)</span>
              </template>
            </span>
          </RouterLink>
        </li>
      </ul>

      <ul class="nav-list nav-list-end">
        <li>
          <RouterLink class="nav-item" :to="{ name: 'profile' }">
            <UserRoundIcon class="nav-icon" :size="20" aria-hidden="true" />
            <span class="nav-label">Profile</span>
          </RouterLink>
        </li>
      </ul>
    </nav>
  </div>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  gap: 2rem;
  padding: 1rem 0.75rem calc(1rem + env(safe-area-inset-bottom))
    calc(0.75rem + env(safe-area-inset-left));
  overflow-y: auto;
  color: var(--color-surface);
  background: var(--color-black);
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
  color: var(--color-black);
  background: var(--color-accent);
  border-radius: var(--radius-control);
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
  color: inherit;
  text-decoration: none;
  border-radius: var(--radius-control);
  transition:
    color var(--transition),
    background-color var(--transition);
}

.nav-item:focus-visible {
  outline: 2px solid var(--color-surface);
  outline-offset: 2px;
}

.nav-item:not([aria-current='page']):hover {
  background: rgb(255 255 255 / 0.14);
}

/* RouterLink sets aria-current on the link to the current view. */
.nav-item[aria-current='page'] {
  font-weight: 600;
  color: var(--color-black);
  background: var(--color-accent);
}

.nav-icon {
  flex-shrink: 0;
}

.nav-dot {
  display: inline-block;
  width: 0.5rem;
  height: 0.5rem;
  margin-left: 0.25rem;
  vertical-align: middle;
  background: var(--color-accent);
  border-radius: 50%;
}

@media (width < 48rem) {
  .sidebar {
    padding: 0.25rem max(0.5rem, env(safe-area-inset-right))
      calc(0.25rem + env(safe-area-inset-bottom)) max(0.5rem, env(safe-area-inset-left));
    overflow: visible;
  }

  .brand {
    display: none;
  }

  .sidebar-nav {
    flex-direction: row;
  }

  /* Grows with its number of links, so all tabs are equally wide. */
  .nav-list {
    flex: 2;
    flex-direction: row;
  }

  .nav-list:has(> li:nth-child(3)) {
    flex: 3;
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
}
</style>
