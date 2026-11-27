<script setup lang="ts">
import { ref } from 'vue'
import AppSidebar from './AppSidebar.vue'
import DashboardHeader from './DashboardHeader.vue'
import DiscoveryMap from '@/features/discovery/DiscoveryMap.vue'
import {
  DEFAULT_DISCOVERY_RADIUS,
  type DiscoveryRadius,
} from '@/features/discovery/discoveryRadius'

const discoveryRadius = ref<DiscoveryRadius>(DEFAULT_DISCOVERY_RADIUS)
const listingCount = ref<number>()
</script>

<template>
  <div class="dashboard">
    <!-- DOM order sets focus order: search before navigation matches the mobile layout, and the
      map comes last so its future focusable markers never sit between the user and the controls. -->
    <DashboardHeader
      v-model:radius="discoveryRadius"
      :listing-count="listingCount"
      class="dashboard-header"
    />
    <AppSidebar class="dashboard-sidebar" />

    <main class="dashboard-map">
      <h1 class="visually-hidden">Explore free items</h1>
      <DiscoveryMap :radius="discoveryRadius" @listings-shown="listingCount = $event" />
    </main>
  </div>
</template>

<style scoped>
.dashboard {
  display: grid;
  grid-template-columns: 15rem minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-areas:
    'sidebar header'
    'sidebar map';
  height: 100dvh;
}

.dashboard-sidebar {
  grid-area: sidebar;
}

.dashboard-header {
  grid-area: header;
}

/* Safe-area padding on the edges that touch the screen keeps the map's corner controls and
   attribution clear of notches and the home indicator. On desktop a small right gutter keeps the
   map off the window edge; mobile keeps the full width for the map. */
.dashboard-map {
  grid-area: map;
  display: grid;
  padding: 0 calc(1rem + env(safe-area-inset-right)) env(safe-area-inset-bottom) 0;
  background: var(--color-canvas);
}

@media (width < 48rem) {
  .dashboard {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto auto;
    grid-template-areas:
      'map'
      'header'
      'sidebar';
  }

  .dashboard-map {
    padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  }
}
</style>
