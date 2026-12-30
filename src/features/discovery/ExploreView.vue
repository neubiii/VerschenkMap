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
      <h1 class="visually-hidden" tabindex="-1">Explore free items</h1>
      <DiscoveryMap :search="searchText" />
    </div>
  </DashboardLayout>
</template>

<style scoped>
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
