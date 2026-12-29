<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import AppSidebar from './AppSidebar.vue'

defineSlots<{
  header?: () => unknown
  default: () => unknown
}>()

const main = useTemplateRef<HTMLElement>('main')
// How much of the top of the scrolling area the sticky page header covers. CSS can't know it: the
// heading, steps and tabs wrap and change, and on small screens only a part stays.
const headerCover = ref('0px')
let observer: ResizeObserver | undefined

onMounted(() => {
  const header = main.value?.querySelector<HTMLElement>(':scope > .page-header')
  if (!main.value || !header) return
  let bar: HTMLElement | null = null
  observer = new ResizeObserver(() => {
    const current = header.querySelector<HTMLElement>('.page-bar')
    // Observing the same element again would report it again, endlessly.
    if (current !== bar) {
      if (bar) observer?.unobserve(bar)
      if (current) observer?.observe(current)
      bar = current
    }
    // The header has no height of its own while only its bar is sticky.
    const top = parseFloat(getComputedStyle(header).top)
    headerCover.value = `${Math.max(header.offsetHeight + top, bar?.offsetHeight ?? 0)}px`
  })
  observer.observe(main.value)
  observer.observe(header)
})

onBeforeUnmount(() => observer?.disconnect())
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

    <main ref="main" class="dashboard-main">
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
  content clear of the header, with room for a field's label. */
.dashboard-main:has(> .page-header) {
  display: block;
  scroll-padding-top: calc(v-bind(headerCover) + 1.5rem);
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
