<script setup lang="ts">
import { ref } from 'vue'
import DashboardHeader from '@/components/layout/DashboardHeader.vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import DiscoveryMap from './DiscoveryMap.vue'
import { DEFAULT_DISCOVERY_RADIUS, type DiscoveryRadius } from './discoveryRadius'

const discoveryRadius = ref<DiscoveryRadius>(DEFAULT_DISCOVERY_RADIUS)
const searchText = ref('')
const postingCount = ref<number>()
</script>

<template>
  <DashboardLayout>
    <template #header>
      <DashboardHeader
        v-model:radius="discoveryRadius"
        v-model:search="searchText"
        :posting-count="postingCount"
      />
    </template>

    <div class="explore">
      <h1 class="visually-hidden">Explore free items</h1>
      <DiscoveryMap
        :radius="discoveryRadius"
        :search="searchText"
        @postings-shown="postingCount = $event"
      />
    </div>
  </DashboardLayout>
</template>

<style scoped>
/* Safe-area padding on the edges that touch the screen keeps the map's corner controls and
   attribution clear of notches and the home indicator. On desktop a small right gutter keeps the
   map off the window edge; mobile keeps the full width for the map. */
.explore {
  display: grid;
  padding: 0 calc(1rem + env(safe-area-inset-right)) env(safe-area-inset-bottom) 0;
}

@media (width < 48rem) {
  .explore {
    padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  }
}
</style>
