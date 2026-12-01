<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import * as L from 'leaflet'
import { ArrowLeftIcon, CrosshairIcon, LocateFixedIcon } from '@lucide/vue'
import 'leaflet/dist/leaflet.css'
import { addOsmTiles, DEVELOPMENT_CENTER } from '@/components/map/mapDefaults'
import { formatCoordinates } from './postingDraft'

const location = defineModel<L.LatLngLiteral>()

const emit = defineEmits<{
  back: []
  review: []
}>()

// Street level, so a tap lands on the right side of the road.
const STREET_ZOOM = 17
const OVERVIEW_ZOOM = 13
// A pickup spot needs street-level precision, unlike the discovery map's coarse position.
const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 60_000,
}
const PIN_ICON = L.divIcon({ className: 'pickup-pin', iconSize: [22, 22] })

const container = useTemplateRef<HTMLDivElement>('container')
const locateStatus = ref('')
const triedReview = ref(false)

// Kept outside Vue reactivity: proxying Leaflet's internal objects breaks identity checks.
let map: L.Map | undefined
let pin: L.Marker | undefined

function showPin() {
  if (!map || !location.value) return
  if (pin) pin.setLatLng(location.value)
  // Not interactive, so a tap on the pin moves it like a tap anywhere else.
  else pin = L.marker(location.value, { icon: PIN_ICON, interactive: false }).addTo(map)
}

function setLocation(latlng: L.LatLng) {
  // Wrapped, because a map panned across the date line reports longitudes beyond ±180.
  const { lat, lng } = latlng.wrap()
  location.value = { lat, lng }
  showPin()
}

function setLocationAtCentre() {
  if (map) setLocation(map.getCenter())
}

// Only moves the map: the donor still chooses the exact spot, since the device's position may be
// imprecise or not where the items are.
function showCurrentLocation() {
  if (!('geolocation' in navigator)) {
    locateStatus.value = 'This browser can’t share your location. Move the map instead.'
    return
  }
  locateStatus.value = 'Finding your location…'
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      // A pending request can't be cancelled, so it may resolve after this step closes.
      if (!map) return
      map.setView([coords.latitude, coords.longitude], STREET_ZOOM)
      locateStatus.value =
        'Map moved to your current location. Tap the exact pickup spot, or set it at the map centre.'
    },
    (error) => {
      if (!map) return
      locateStatus.value =
        error.code === error.PERMISSION_DENIED
          ? 'Location access wasn’t allowed. Move the map to the pickup spot instead.'
          : 'Your location couldn’t be found. Move the map to the pickup spot instead.'
    },
    GEOLOCATION_OPTIONS,
  )
}

function review() {
  triedReview.value = true
  if (location.value) emit('review')
  else container.value?.focus()
}

onMounted(() => {
  if (!container.value) return
  map = L.map(container.value, {
    center: location.value ?? DEVELOPMENT_CENTER,
    zoom: location.value ? STREET_ZOOM : OVERVIEW_ZOOM,
  })
  addOsmTiles(map)
  map.on('click', ({ latlng }) => setLocation(latlng))
  showPin()
})

onBeforeUnmount(() => {
  map?.remove()
  map = undefined
  pin = undefined
})
</script>

<template>
  <div class="pickup">
    <section class="panel" aria-labelledby="pickup-heading">
      <h2 id="pickup-heading" class="panel-title">Where can the items be picked up?</h2>
      <p id="pickup-help" class="hint">
        Tap or click the spot on the map. With a keyboard, move the map with the arrow keys and zoom
        with + and −, then set the location at the map centre.
      </p>

      <div class="locate">
        <button class="button" type="button" @click="showCurrentLocation">
          <LocateFixedIcon :size="18" aria-hidden="true" />
          Use my current location
        </button>
        <p class="hint" role="status">{{ locateStatus }}</p>
      </div>

      <div class="picker">
        <div
          ref="container"
          class="picker-map"
          role="region"
          aria-label="Map for choosing the pickup location"
          aria-describedby="pickup-help"
        ></div>
        <CrosshairIcon class="crosshair" :size="28" aria-hidden="true" />
      </div>

      <button class="button set-centre" type="button" @click="setLocationAtCentre">
        <CrosshairIcon :size="18" aria-hidden="true" />
        Set pickup location at map centre
      </button>

      <p class="chosen" role="status">
        {{
          location
            ? `Pickup location: ${formatCoordinates(location)}`
            : 'No pickup location set yet.'
        }}
      </p>
      <p class="hint">
        Map coordinates only, not a checked street address.
        <template v-if="!location">
          Until you move it, the map shows Mannheim (development default).
        </template>
      </p>
      <p v-if="triedReview && !location" class="field-error" role="alert">
        Set a pickup location on the map before reviewing.
      </p>
    </section>

    <div class="step-actions">
      <button class="button" type="button" @click="emit('back')">
        <ArrowLeftIcon :size="18" aria-hidden="true" />
        Back to items
      </button>
      <button class="button button-primary" type="button" @click="review">Review draft</button>
    </div>
  </div>
</template>

<style scoped>
.pickup {
  display: grid;
  gap: 1rem;
}

.locate {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  align-items: center;
  margin-top: 0.75rem;
}

.picker {
  position: relative;
  margin-top: 0.75rem;
}

/* Isolated so the crosshair can sit above Leaflet's panes and controls. */
.picker-map {
  height: min(26rem, 55dvh);
  isolation: isolate;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
}

.picker-map:focus-visible {
  outline: 2px solid var(--color-ink);
  outline-offset: 2px;
}

/* Marks the point "Set pickup location at map centre" uses; clicks pass through to the map. */
.crosshair {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 1;
  color: var(--color-ink);
  pointer-events: none;
  filter: drop-shadow(0 0 2px var(--color-surface));
  transform: translate(-50%, -50%);
}

/* Leaflet creates the pin outside this template. */
.picker-map :deep(.pickup-pin) {
  background: var(--color-accent);
  border: 3px solid var(--color-ink);
  border-radius: 50%;
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
}

.set-centre {
  margin-top: 0.75rem;
}

.chosen {
  margin: 0.75rem 0 0;
  font-weight: 600;
}

.step-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  justify-content: space-between;
}

@media (width < 48rem) {
  .picker-map {
    height: min(22rem, 50dvh);
  }

  .step-actions .button {
    flex: 1 1 100%;
  }
}
</style>
