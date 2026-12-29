<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import * as L from 'leaflet'
import { ArrowLeftIcon, ArrowRightIcon, CrosshairIcon, LocateFixedIcon } from '@lucide/vue'
import 'leaflet/dist/leaflet.css'
import { addOsmTiles, DEVELOPMENT_CENTER, motionOptions } from '@/components/map/mapDefaults'
import { isZoomAnimating, onNavigation, removeMap } from '@/components/map/mapNavigation'
import ZoomControls from '@/components/map/ZoomControls.vue'
import { findAddress, isGeocodingAvailable, type AddressMatch } from './geocoding'
import PickupAddressField from './PickupAddressField.vue'
import { roundLocation } from './postingDraft'

const location = defineModel<L.LatLngLiteral>()
const address = defineModel<string>('address', { required: true })
const filledAddress = defineModel<string>('filledAddress', { required: true })
const showIdentity = defineModel<boolean>('showIdentity', { required: true })

const emit = defineEmits<{ review: []; back: [] }>()

defineSlots<{
  exit?: () => unknown
}>()

const STREET_ZOOM = 17
const OVERVIEW_ZOOM = 13
const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 60_000,
}
const PIN_ICON = L.divIcon({ className: 'pickup-pin', iconSize: [22, 22] })
const LOOKUP_DELAY_MS = 500
const PRECISE_METRES = 100

type AddressState =
  | { status: 'idle' | 'looking-up' }
  | { status: 'filled'; approximate: boolean; fromSuggestion: boolean }
  | { status: 'not-found' | 'lookup-failed'; keptOwnAddress: boolean }

const container = useTemplateRef<HTMLDivElement>('container')
const locateStatus = ref('')
const canZoomIn = ref(true)
const canZoomOut = ref(true)
const triedReview = ref(false)
const addressState = ref<AddressState>({ status: 'idle' })

let map: L.Map | undefined
let pin: L.Marker | undefined
let waitingSpot: L.LatLngLiteral | undefined
let lookupTimer: ReturnType<typeof setTimeout> | undefined
let lookupRequest: AbortController | undefined
const locateRequest = shallowRef<object>()

const ownAddress = computed(
  () => address.value.trim() !== '' && address.value !== filledAddress.value,
)

const lookupStatus = computed(() => {
  const state = addressState.value
  switch (state.status) {
    case 'looking-up':
      return 'Looking up the address for the pin…'
    case 'filled':
      if (state.fromSuggestion) {
        return state.approximate
          ? 'This address is only approximate. Click the exact pickup spot on the map.'
          : 'Pin placed. Click the map if the items are elsewhere.'
      }
      return state.approximate
        ? 'Filled in from the pin, but only approximate. Please check it.'
        : 'Filled in from the pin. You can edit it.'
    case 'not-found':
      return state.keptOwnAddress
        ? 'No address was found for the new pin. Check that your address still matches it.'
        : 'No address was found for this spot. Type one, or leave it empty.'
    case 'lookup-failed':
      return state.keptOwnAddress
        ? 'The address for the new pin couldn’t be looked up. Check that your address still matches it.'
        : 'The address couldn’t be looked up. Type it yourself, or leave it empty.'
    default:
      return ''
  }
})

const addressStatus = computed(() =>
  [locateStatus.value, lookupStatus.value].filter(Boolean).join(' '),
)

const reviewError = computed(() =>
  triedReview.value && !location.value
    ? 'Choose a suggested address or place a pin on the map.'
    : '',
)

function showPin(latlng: L.LatLngLiteral) {
  if (!map) return
  if (pin) pin.setLatLng(latlng)
  else pin = L.marker(latlng, { icon: PIN_ICON, interactive: false, keyboard: false }).addTo(map)
}

// `location.value` changes only once the parent re-renders, so the pin gets the value directly.
function setLocation(latlng: L.LatLngLiteral) {
  waitingSpot = undefined
  cancelLocate()
  locateStatus.value = ''
  const rounded = roundLocation(latlng)
  location.value = rounded
  showPin(rounded)
}

function showSpot(spot: L.LatLngLiteral) {
  waitingSpot = spot
  showWaitingSpot()
}

function showWaitingSpot() {
  if (!map || !waitingSpot || isZoomAnimating(map)) return
  const spot = waitingSpot
  waitingSpot = undefined
  map.setView(spot, STREET_ZOOM)
}

function setLocationFromMap(latlng: L.LatLng) {
  // Longitudes exceed ±180 once the map is panned across the date line.
  setLocation(latlng.wrap())
  lookUpAddress()
}

function setLocationAtCentre() {
  if (map) setLocationFromMap(map.getCenter())
}

function fillAddress(match: AddressMatch, fromSuggestion: boolean) {
  address.value = match.address
  filledAddress.value = match.address
  addressState.value = { status: 'filled', approximate: match.approximate, fromSuggestion }
}

function cancelAddressLookup() {
  clearTimeout(lookupTimer)
  lookupRequest?.abort()
  lookupRequest = undefined
}

function lookUpAddress() {
  cancelAddressLookup()
  if (!isGeocodingAvailable) return
  if (!ownAddress.value) address.value = filledAddress.value = ''
  addressState.value = { status: 'looking-up' }
  lookupTimer = setTimeout(runAddressLookup, LOOKUP_DELAY_MS)
}

async function runAddressLookup() {
  if (!location.value) return
  const request = new AbortController()
  lookupRequest = request
  try {
    const match = await findAddress(location.value, request.signal)
    if (request !== lookupRequest) return
    if (match) fillAddress(match, false)
    else addressState.value = { status: 'not-found', keptOwnAddress: ownAddress.value }
  } catch {
    if (request !== lookupRequest) return
    addressState.value = { status: 'lookup-failed', keptOwnAddress: ownAddress.value }
  } finally {
    if (request === lookupRequest) lookupRequest = undefined
  }
}

function suggestionBias() {
  const centre = map?.getCenter()
  return centre && !centre.equals(DEVELOPMENT_CENTER) ? centre : undefined
}

function onAddressEdit() {
  cancelAddressLookup()
  cancelLocate()
  locateStatus.value = ''
  addressState.value = { status: 'idle' }
}

function chooseSuggestion(match: AddressMatch) {
  cancelAddressLookup()
  setLocation(match.location)
  showSpot(match.location)
  fillAddress(match, true)
}

function cancelLocate(message = '') {
  if (!locateRequest.value) return
  locateRequest.value = undefined
  locateStatus.value = message
}

function onMapMoved() {
  waitingSpot = undefined
  cancelLocate('Your location wasn’t used, because you moved the map.')
}

function useCurrentLocation() {
  if (locateRequest.value) return
  if (!('geolocation' in navigator)) {
    locateStatus.value = 'This browser can’t share your location. Set the pin on the map instead.'
    return
  }
  const request = {}
  locateRequest.value = request
  locateStatus.value = 'Finding your location…'
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      if (request !== locateRequest.value) return
      locateRequest.value = undefined
      const position = { lat: coords.latitude, lng: coords.longitude }
      setLocation(position)
      showSpot(position)
      lookUpAddress()
      if (coords.accuracy > PRECISE_METRES) {
        locateStatus.value = 'Your location is only approximate, so check the pin on the map.'
      } else if (!isGeocodingAvailable) {
        locateStatus.value = 'Pin placed at your location.'
      }
    },
    (error) => {
      if (request !== locateRequest.value) return
      locateRequest.value = undefined
      locateStatus.value =
        error.code === error.PERMISSION_DENIED
          ? 'Location access wasn’t allowed. Set the pin on the map instead.'
          : 'Your location couldn’t be found. Set the pin on the map instead.'
    },
    GEOLOCATION_OPTIONS,
  )
}

function updateZoomLimits() {
  if (!map) return
  canZoomIn.value = map.getZoom() < map.getMaxZoom()
  canZoomOut.value = map.getZoom() > map.getMinZoom()
}

function review() {
  triedReview.value = true
  if (location.value) emit('review')
  else container.value?.focus()
}

onMounted(() => {
  if (!container.value) return
  map = L.map(container.value, {
    ...motionOptions(),
    center: location.value ?? DEVELOPMENT_CENTER,
    zoom: location.value ? STREET_ZOOM : OVERVIEW_ZOOM,
    zoomControl: false,
  })
  map.attributionControl.setPrefix(false)
  addOsmTiles(map)
  map.on('click', ({ latlng }) => setLocationFromMap(latlng))
  onNavigation(map, onMapMoved)
  map.on('zoomend', updateZoomLimits)
  map.on('moveend', showWaitingSpot)
  if (location.value) showPin(location.value)
})

onBeforeUnmount(() => {
  cancelAddressLookup()
  cancelLocate()
  // Cleared first, since remove() can fire moveend.
  const removed = map
  map = undefined
  if (removed) removeMap(removed)
  pin = undefined
})
</script>

<template>
  <div class="pickup">
    <section class="panel address-panel" aria-labelledby="address-heading">
      <h2 id="address-heading" class="panel-title">Address</h2>
      <PickupAddressField
        v-model="address"
        :status="addressStatus"
        :near="suggestionBias"
        @edit="onAddressEdit"
        @choose="chooseSuggestion"
      >
        <template #action>
          <button
            class="button locate"
            type="button"
            :aria-disabled="!!locateRequest"
            @click="useCurrentLocation"
          >
            <LocateFixedIcon :size="18" aria-hidden="true" />
            Use my current location
          </button>
        </template>
      </PickupAddressField>
    </section>

    <div class="picker">
      <div
        ref="container"
        class="picker-map"
        role="region"
        aria-label="Map for choosing the pickup location"
        aria-describedby="map-instruction map-help"
      ></div>
      <p id="map-help" class="visually-hidden">
        With the keyboard, move the map with the arrow keys and zoom with plus and minus, then use
        the “Place pin at map centre” button after it.
      </p>
      <CrosshairIcon class="crosshair" :size="28" aria-hidden="true" />
      <button class="button place-at-centre" type="button" @click="setLocationAtCentre">
        Place pin at map centre
      </button>
      <ZoomControls
        class="map-zoom"
        :can-zoom-in="canZoomIn"
        :can-zoom-out="canZoomOut"
        @zoom-in="map?.zoomIn()"
        @zoom-out="map?.zoomOut()"
      />
      <p id="map-instruction" class="map-instruction">
        Click on the map to set your exact pickup location.
      </p>
      <p class="visually-hidden" role="status">{{ location ? 'Pickup pin placed.' : '' }}</p>
    </div>

    <section class="panel identity">
      <h2 id="identity-heading" class="panel-title">Your name</h2>
      <p id="identity-help" class="hint">
        Choose whether to display your name or remain anonymous for this posting.
      </p>
      <div role="radiogroup" aria-labelledby="identity-heading" aria-describedby="identity-help">
        <label class="choice">
          <input v-model="showIdentity" type="radio" name="identity" :value="false" />
          <span class="choice-label">Remain anonymous</span>
        </label>
        <label class="choice">
          <input v-model="showIdentity" type="radio" name="identity" :value="true" />
          <span class="choice-label">Show my name</span>
        </label>
      </div>
    </section>

    <div class="end">
      <p v-if="reviewError" class="field-error" role="alert">{{ reviewError }}</p>
      <div class="step-actions">
        <button class="button" type="button" @click="emit('back')">
          <ArrowLeftIcon :size="18" aria-hidden="true" />
          Back<span class="visually-hidden"> to items</span>
        </button>
        <slot name="exit"></slot>
        <button class="button button-primary" type="button" @click="review">
          Next: review
          <ArrowRightIcon :size="18" aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pickup {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
}

.end {
  display: grid;
  gap: 0.5rem;
}

.picker {
  position: relative;
  isolation: isolate;
}

.picker-map {
  height: min(22rem, 50dvh);
  isolation: isolate;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-panel);
}

.map-zoom,
.place-at-centre,
.map-instruction {
  position: absolute;
  z-index: 1;
}

.map-zoom {
  top: 0.75rem;
  right: 0.75rem;
}

.locate {
  margin-top: 0.5rem;
  padding-inline: 0.75rem;
  font-size: 0.875rem;
}

.choice {
  display: flex;
  gap: 0.75rem;
  align-items: flex-start;
  margin-top: 0.5rem;
  padding: 0.625rem 0.75rem;
  cursor: pointer;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
  transition:
    background-color var(--transition),
    border-color var(--transition);
}

.choice:has(input:checked) {
  background: var(--color-accent-soft);
  border-color: var(--color-ink);
}

.choice input {
  flex-shrink: 0;
  width: 1.125rem;
  height: 1.125rem;
  margin: 0.1875rem 0 0;
  accent-color: var(--color-ink);
}

.choice-label {
  font-weight: 600;
}

.map-instruction {
  bottom: 2rem;
  left: 0.75rem;
  max-width: calc(100% - 1.5rem);
  margin: 0;
  padding: 0.375rem 0.75rem;
  pointer-events: none;
  font-size: 0.875rem;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
}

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

.place-at-centre {
  top: 0.75rem;
  left: 0.75rem;
  max-width: calc(100% - 2 * var(--control-size) - 2.25rem);
  padding-inline: 0.75rem;
  font-size: 0.875rem;
  line-height: 1.2;
}

.picker:not(:has(:focus-visible)) :is(.crosshair, .place-at-centre) {
  pointer-events: none;
  opacity: 0;
}

.picker-map :deep(.pickup-pin) {
  background: var(--color-accent);
  border: 1px solid var(--color-black);
  border-radius: 50%;
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
}

@media (width >= 64rem) {
  .pickup {
    grid-template-rows: auto 1fr auto;
    grid-template-columns: 22rem minmax(0, 1fr);
  }

  .picker {
    grid-row: 1 / 3;
    grid-column: 2;
  }

  .picker-map {
    height: min(32rem, 62dvh);
  }

  .identity {
    align-self: start;
  }

  .end {
    grid-column: 1 / -1;
  }
}
</style>
