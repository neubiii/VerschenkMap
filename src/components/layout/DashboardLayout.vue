<script setup lang="ts">
import AppSidebar from './AppSidebar.vue'
import DashboardHeader from './DashboardHeader.vue'
import DiscoveryMap from '@/features/discovery/DiscoveryMap.vue'
</script>

<template>
  <div class="dashboard">
    <!-- DOM order sets focus order: search before navigation matches the mobile layout, and the
      map comes last so its future focusable markers never sit between the user and the controls. -->
    <DashboardHeader class="dashboard-header" />
    <AppSidebar class="dashboard-sidebar" />

    <main class="dashboard-map">
      <h1 class="visually-hidden">Explore free items</h1>
      <DiscoveryMap />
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
   attribution clear of notches and the home indicator. */
.dashboard-map {
  grid-area: map;
  display: grid;
  padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) 0;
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
