<script setup lang="ts">
import { ref } from 'vue'
import DashboardHeader from '@/components/layout/DashboardHeader.vue'
import DashboardLayout from '@/components/layout/DashboardLayout.vue'
import DiscoveryMap from './DiscoveryMap.vue'

const searchText = ref('')
</script>

<template>
  <DashboardLayout>
    <template #header>
      <DashboardHeader v-model:search="searchText" />
    </template>

    <div class="explore">
      <h1 class="visually-hidden">Explore free items</h1>
      <DiscoveryMap :search="searchText" />
    </div>
  </DashboardLayout>
</template>

<style scoped>
/* Safe-area padding on the edges that touch the screen keeps the map's controls and attribution
   clear of notches and the home indicator. Mobile gives the full width to the map. */
.explore {
  display: grid;
  padding: 0.5rem calc(0.5rem + env(safe-area-inset-right))
    calc(0.5rem + env(safe-area-inset-bottom)) 0.5rem;
}

@media (width < 48rem) {
  .explore {
    padding: env(safe-area-inset-top) 0 0;
  }
}
</style>
