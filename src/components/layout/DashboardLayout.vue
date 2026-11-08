<script setup lang="ts">
import AppSidebar from './AppSidebar.vue'
import DashboardHeader from './DashboardHeader.vue'
</script>

<template>
  <div class="dashboard">
    <!-- DOM order sets focus order: search before navigation matches the mobile layout, and the
      map comes last so its future focusable markers never sit between the user and the controls. -->
    <DashboardHeader class="dashboard-header" />
    <AppSidebar class="dashboard-sidebar" />

    <main class="dashboard-map">
      <h1 class="visually-hidden">Explore free items</h1>
      <p class="map-placeholder">The interactive map will appear here.</p>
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

.dashboard-map {
  grid-area: map;
  display: grid;
  place-items: center;
  padding: 1.5rem;
  background-color: var(--color-canvas);
  background-image: radial-gradient(var(--color-line) 1px, transparent 1px);
  background-size: 1.5rem 1.5rem;
}

.map-placeholder {
  margin: 0;
  color: var(--color-muted);
  text-align: center;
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
}
</style>
