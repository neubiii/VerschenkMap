<script setup lang="ts">
import AppSidebar from './AppSidebar.vue'

defineSlots<{
  header?: () => unknown
  default: () => unknown
}>()
</script>

<template>
  <div class="dashboard">
    <!-- DOM order sets focus order: a view's search header comes before navigation, matching the
      mobile layout, and the main content comes last so map markers never sit between the user
      and the controls. -->
    <div v-if="$slots.header" class="dashboard-header">
      <slot name="header" />
    </div>
    <AppSidebar class="dashboard-sidebar" />

    <main class="dashboard-main">
      <slot />
    </main>
  </div>
</template>

<style scoped>
.dashboard {
  display: grid;
  grid-template-columns: 13rem minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-areas:
    'sidebar header'
    'sidebar main';
  height: 100dvh;
}

.dashboard-sidebar {
  grid-area: sidebar;
}

.dashboard-header {
  grid-area: header;
}

/* Positioned, so visually hidden text scrolls with it instead of lengthening the page. */
.dashboard-main {
  position: relative;
  grid-area: main;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  overflow-y: auto;
  background: var(--color-canvas);
}

/* Not a grid, whose row the sticky header couldn't leave. The padding keeps focused and scrolled-to
  content clear of the header. */
.dashboard-main:has(> .page-header) {
  display: block;
  scroll-padding-top: 10rem;
}

.dashboard-main:has(> .page-header .steps) {
  scroll-padding-top: 13rem;
}

.dashboard-main:has(> .page-header .steps + .tabs) {
  scroll-padding-top: 16rem;
}

@media (width < 48rem) or (height < 36rem) {
  .dashboard-main:has(> .page-header),
  .dashboard-main:has(> .page-header .steps) {
    scroll-padding-top: 5.5rem;
  }

  .dashboard-main:has(> .page-header .steps + .tabs) {
    scroll-padding-top: 8.5rem;
  }
}

@media (width < 48rem) {
  .dashboard {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto auto;
    grid-template-areas:
      'main'
      'header'
      'sidebar';
  }
}
</style>
