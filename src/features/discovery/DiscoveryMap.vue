<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// Temporary development center (Mannheim city centre), not the user's location.
// Replace it when geolocation is implemented.
const DEVELOPMENT_CENTER: L.LatLngTuple = [49.4875, 8.466]
const INITIAL_ZOOM = 13

const container = useTemplateRef<HTMLDivElement>('container')

// Kept outside Vue reactivity: proxying Leaflet's internal objects breaks identity checks
// and adds overhead for no benefit.
let map: L.Map | undefined

onMounted(() => {
  if (!container.value) return

  map = L.map(container.value).setView(DEVELOPMENT_CENTER, INITIAL_ZOOM)

  // OSM tile usage policy: single host without subdomains, max zoom 19, visible attribution.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map)
})

onBeforeUnmount(() => {
  map?.remove()
  map = undefined
})
</script>

<template>
  <div ref="container" class="discovery-map" role="region" aria-label="Map"></div>
</template>

<style scoped>
.discovery-map {
  background: var(--color-canvas);
}
</style>
