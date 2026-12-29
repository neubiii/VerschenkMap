<script setup lang="ts">
import { XIcon } from '@lucide/vue'
</script>

<template>
  <RouterLink class="button button-tertiary" :to="{ name: 'profile', query: { tab: 'posted' } }">
    <XIcon :size="18" aria-hidden="true" />
    Exit editing
  </RouterLink>
</template>
