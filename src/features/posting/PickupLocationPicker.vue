<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import * as L from 'leaflet'
import { ArrowLeftIcon, ArrowRightIcon, CrosshairIcon, LocateFixedIcon } from '@lucide/vue'
import 'leaflet/dist/leaflet.css'
import { addOsmTiles, DEVELOPMENT_CENTER } from '@/components/map/mapDefaults'
import { findAddress, isGeocodingAvailable, type AddressMatch } from './geocoding'
import PickupAddressField from './PickupAddressField.vue'
import { roundLocation } from './postingDraft'

const location = defineModel<L.LatLngLiteral>()
const address = defineModel<string>('address', { required: true })
// The address last filled in from a lookup. While the field still holds it, the donor hasn't
// edited it, so it can be cleared when the pin moves and no new address is found.
const filledAddress = defineModel<string>('filledAddress', { required: true })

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
// Waits for the pin to settle, so a few quick taps to adjust it cost one lookup, not one each.
const LOOKUP_DELAY_MS = 500

type AddressState =
  | { status: 'idle' | 'looking-up' }
  | { status: 'filled'; approximate: boolean; fromSuggestion: boolean }
  | { status: 'not-found' | 'lookup-failed'; keptOwnAddress: boolean }

const container = useTemplateRef<HTMLDivElement>('container')
const locateStatus = ref('')
const triedReview = ref(false)
const addressState = ref<AddressState>({ status: 'idle' })

// Kept outside Vue reactivity: proxying Leaflet's internal objects breaks identity checks.
let map: L.Map | undefined
let pin: L.Marker | undefined
let lookupTimer: ReturnType<typeof setTimeout> | undefined
let lookupRequest: AbortController | undefined
// Set while the device's position is requested. That request can't be cancelled, so choosing a
// spot or moving the map meanwhile only marks it outdated.
let locateRequest: object | undefined

const ownAddress = computed(
  () => address.value.trim() !== '' && address.value !== filledAddress.value,
)

const addressStatus = computed(() => {
  const state = addressState.value
  switch (state.status) {
    case 'looking-up':
      return 'Looking up the address for the pin…'
    case 'filled':
      if (state.fromSuggestion) {
        return state.approximate
          ? 'Pin placed, but this address is only approximate. Tap the exact pickup spot on the map.'
          : 'Pin placed at this address. If the items are elsewhere, such as across the road, tap the exact spot on the map.'
      }
      return state.approximate
        ? 'Filled in from the pin, but only approximately. Check it and add the house number or directions.'
        : 'Filled in from the pin. Check it, and add directions if they help.'
    case 'not-found':
      return state.keptOwnAddress
        ? 'No address was found for the new pin. Check that your address still matches it.'
        : 'No address was found for this spot. Type one, or leave it empty: finders will use the map pin.'
    case 'lookup-failed':
      return state.keptOwnAddress
        ? 'The address for the new pin couldn’t be looked up. Check that your address still matches it.'
        : 'The address couldn’t be looked up. Type it yourself, or leave it empty: finders will use the map pin.'
    default:
      return ''
  }
})

const reviewError = computed(() =>
  triedReview.value && !location.value
    ? 'Choose the pickup spot on the map, or choose a suggested address, before reviewing.'
    : '',
)

function showPin(latlng: L.LatLngLiteral) {
  if (!map) return
  if (pin) pin.setLatLng(latlng)
  // Not interactive, so a tap on the pin moves it like a tap anywhere else.
  else pin = L.marker(latlng, { icon: PIN_ICON, interactive: false }).addTo(map)
}

// The pin gets the new location directly: with the parent's v-model, `location.value` only
// changes once the parent has re-rendered, so reading it back here would return the old value.
function setLocation(latlng: L.LatLngLiteral) {
  cancelLocate()
  const rounded = roundLocation(latlng)
  location.value = rounded
  showPin(rounded)
}

function setLocationFromMap(latlng: L.LatLng) {
  // Wrapped, because a map panned across the date line reports longitudes beyond ±180.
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

// A found address replaces the field, since the donor chose a new spot. If none is found, the
// donor's own text stays, but a filled-in address for the old pin doesn't.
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

// Ranks suggestions near the area the donor is looking at, but not near the development default,
// which says nothing about where the donor is.
function suggestionBias() {
  const centre = map?.getCenter()
  return centre && !centre.equals(DEVELOPMENT_CENTER) ? centre : undefined
}

// The donor is now writing the address, so feedback about the pin's address no longer applies, and
// a pending lookup must not overwrite the text.
function onAddressEdit() {
  cancelAddressLookup()
  addressState.value = { status: 'idle' }
}

function chooseSuggestion(match: AddressMatch) {
  cancelAddressLookup()
  setLocation(match.location)
  map?.setView(match.location, STREET_ZOOM)
  fillAddress(match, true)
}

function cancelLocate() {
  if (!locateRequest) return
  locateRequest = undefined
  locateStatus.value = ''
}

// Only moves the map: the donor still chooses the exact spot, since the device's position may be
// imprecise or not where the items are.
function showCurrentLocation() {
  if (!('geolocation' in navigator)) {
    locateStatus.value = 'This browser can’t share your location. Move the map instead.'
    return
  }
  const request = {}
  locateRequest = request
  locateStatus.value = 'Finding your location…'
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      if (request !== locateRequest) return
      locateRequest = undefined
      map?.setView([coords.latitude, coords.longitude], STREET_ZOOM)
      locateStatus.value =
        'Map moved to your current location. Tap the exact pickup spot, or place the pin at the map centre.'
    },
    (error) => {
      if (request !== locateRequest) return
      locateRequest = undefined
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
  map.on('click', ({ latlng }) => setLocationFromMap(latlng))
  // The donor's own navigation outranks a late device position. Not `movestart`: Leaflet also
  // fires it on resize, such as a mobile browser bar collapsing while the position is pending.
  map.on('dragstart zoomstart', cancelLocate)
  map.on('keydown', ({ originalEvent }) => {
    if (originalEvent.key.startsWith('Arrow')) cancelLocate()
  })
  if (location.value) showPin(location.value)
})

onBeforeUnmount(() => {
  cancelAddressLookup()
  cancelLocate()
  map?.remove()
  map = undefined
  pin = undefined
})
</script>

<template>
  <div class="pickup">
    <section class="panel pickup-panel" aria-labelledby="pickup-heading">
      <div>
        <h2 id="pickup-heading" class="panel-title">Where can the items be picked up?</h2>

        <PickupAddressField
          v-model="address"
          has-map
          :status="addressStatus"
          :near="suggestionBias"
          @edit="onAddressEdit"
          @choose="chooseSuggestion"
        />

        <p id="pickup-help" class="hint map-help">
          Tap the exact pickup spot on the map. With a keyboard, move the map with the arrow keys,
          zoom with + and −, then place the pin at the centre.
        </p>
        <div class="locate">
          <button class="button" type="button" @click="showCurrentLocation">
            <LocateFixedIcon :size="18" aria-hidden="true" />
            Move map to my location
          </button>
          <p class="hint" role="status">{{ locateStatus }}</p>
        </div>
      </div>

      <div>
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
          Place pickup pin at map centre
        </button>

        <p :class="['chosen', { set: location }]" role="status">
          {{
            location ? 'Pickup spot set: the yellow pin marks it.' : 'No pickup spot chosen yet.'
          }}
        </p>
        <p v-if="!location" class="hint">The map starts in Mannheim (development default).</p>
      </div>
    </section>

    <p v-if="reviewError" class="field-error" role="alert">{{ reviewError }}</p>

    <div class="step-actions">
      <button class="button" type="button" @click="emit('back')">
        <ArrowLeftIcon :size="18" aria-hidden="true" />
        Back<span class="visually-hidden"> to items</span>
      </button>
      <button class="button button-primary" type="button" @click="review">
        Next: review
        <ArrowRightIcon :size="18" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.pickup {
  display: grid;
  gap: 1rem;
}

.pickup-panel {
  display: grid;
  gap: 1rem 1.5rem;
}

@media (width >= 64rem) {
  .pickup-panel {
    grid-template-columns: 19rem minmax(0, 1fr);
  }
}

.map-help {
  margin-top: 1rem;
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
}

/* Isolated so the crosshair can sit above Leaflet's panes and controls. */
.picker-map {
  height: min(30rem, 60dvh);
  isolation: isolate;
  background: var(--color-canvas);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
}

.picker-map:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

/* Marks where "Place pickup pin at map centre" puts the pin. Shown only while that matters, so
  the yellow pin is the only lasting marker; clicks pass through to the map. */
.crosshair {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 1;
  display: none;
  color: var(--color-ink);
  pointer-events: none;
  filter: drop-shadow(0 0 2px var(--color-surface));
  transform: translate(-50%, -50%);
}

.picker:has(.picker-map:focus-visible) .crosshair,
.picker:has(+ .set-centre:is(:hover, :focus-visible)) .crosshair {
  display: block;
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

.chosen.set {
  padding: 0.5rem 0.875rem;
  background: var(--color-accent-soft);
  border-radius: var(--radius-control);
}

@media (width < 48rem) {
  .picker-map {
    height: min(22rem, 50dvh);
  }
}
</style>
