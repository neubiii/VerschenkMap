<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import * as L from 'leaflet'
import { GiftIcon, PackageIcon } from '@lucide/vue'
import 'leaflet/dist/leaflet.css'
import type { DiscoveryRadius } from './discoveryRadius'
import type { Listing } from './listing'
import { nearbySampleListings } from './sampleListings'

const props = defineProps<{
  radius: DiscoveryRadius
}>()

const emit = defineEmits<{
  listingsShown: [count: number]
}>()

// Development fallback (Mannheim city centre) shown until or unless the browser provides a
// location. It is never the user's location, and the notice says so.
const DEVELOPMENT_CENTER: L.LatLngTuple = [49.4875, 8.466]

// Coarse positioning is enough for a discovery area of a few kilometres and resolves faster than
// GPS. A position up to five minutes old is still useful at this scale. The timeout only counts
// after permission is granted, so an unanswered prompt leaves the status at 'locating'.
const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 10_000,
  maximumAge: 5 * 60_000,
}

type LocationStatus = 'locating' | 'located' | 'unsupported' | 'denied' | 'unavailable' | 'timeout'

const FALLBACK_NOTE = 'The map shows Mannheim (development default), not your location.'

const STATUS_MESSAGES: Record<LocationStatus, string> = {
  locating: `Waiting for your location. ${FALLBACK_NOTE}`,
  located: 'Map centred on your location.',
  unsupported: `This browser does not support location access. ${FALLBACK_NOTE}`,
  denied: `Location access was not allowed. ${FALLBACK_NOTE}`,
  unavailable: `Your location could not be determined. ${FALLBACK_NOTE}`,
  timeout: `Finding your location took too long. ${FALLBACK_NOTE}`,
}

const container = useTemplateRef<HTMLDivElement>('container')
const itemIcon = useTemplateRef<HTMLSpanElement>('itemIcon')
const groupIcon = useTemplateRef<HTMLSpanElement>('groupIcon')
const status = ref<LocationStatus>('locating')
const message = computed(() => STATUS_MESSAGES[status.value])

// OSM tile usage policy maximum.
const MAX_ZOOM = 19
const MARKER_SIZE: L.PointTuple = [30, 30]
// More than half a marker, so markers at the edge of the area stay fully visible.
const FIT_PADDING: L.PointTuple = [24, 24]
// Spherical earth radius used by Leaflet's distance calculations.
const EARTH_RADIUS = 6_371_000
const RING_POINTS = 128
const WORLD: L.LatLngTuple[] = [
  [90, -180],
  [90, 180],
  [-90, 180],
  [-90, -180],
]
const DAY = 86_400_000

// Kept outside Vue reactivity: proxying Leaflet's internal objects breaks identity checks
// and adds overhead for no benefit.
let map: L.Map | undefined
let outsideShade: L.Polygon | undefined
let discoveryCircle: L.Polygon | undefined
let listingMarkers: L.LayerGroup | undefined
let discoveryCenter = L.latLng(DEVELOPMENT_CENTER)

// Built with DOM APIs rather than an HTML string so listing titles are never parsed as HTML.
// role="img" because markers cannot be selected yet; Leaflet's keyboard option would make them
// focusable buttons that do nothing.
function listingIcon(listing: Listing) {
  const marker = document.createElement('span')
  marker.setAttribute('role', 'img')
  const icon = (listing.kind === 'item' ? itemIcon : groupIcon).value?.firstElementChild
  if (icon) marker.append(icon.cloneNode(true))

  const days = daysSince(listing.createdAt)
  const posted = days === 0 ? 'posted today' : `posted ${days} ${days === 1 ? 'day' : 'days'} ago`
  if (listing.kind === 'item') {
    marker.className = 'listing-marker listing-marker-item'
    marker.setAttribute('aria-label', `Demo item: ${listing.title}, ${posted}`)
  } else {
    marker.className = 'listing-marker listing-marker-group'
    const objects = listing.count === undefined ? '' : `, ${listing.count} objects`
    marker.setAttribute('aria-label', `Demo surprise group: ${listing.title}${objects}, ${posted}`)
    if (listing.count !== undefined) {
      const badge = document.createElement('span')
      badge.className = 'listing-count-badge'
      badge.textContent = String(listing.count)
      marker.append(badge)
    }
  }

  const age = document.createElement('span')
  age.className = 'listing-age'
  age.textContent = days === 0 ? 'Today' : `${days}d ago`
  marker.append(age)
  return L.divIcon({ html: marker, className: '', iconSize: MARKER_SIZE })
}

// Calendar days, so a listing posted late yesterday reads "1d ago" rather than "Today". Rounded
// because a day spanning a daylight-saving change is not exactly 24 hours.
function daysSince(date: Date) {
  const startOfDay = (day: Date) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  return Math.round((startOfDay(new Date()) - startOfDay(date)) / DAY)
}

// The outline and the shading's hole share these points, so their edges always line up. Within a few
// meters of the true circle at 5 km, far closer than any listing is placed to the edge.
function circleRing(center: L.LatLng, radius: number) {
  const latRadius = (radius / EARTH_RADIUS) * (180 / Math.PI)
  const lngRadius = latRadius / Math.cos((center.lat * Math.PI) / 180)
  return Array.from({ length: RING_POINTS }, (_, i) => {
    const angle = (2 * Math.PI * i) / RING_POINTS
    return L.latLng(
      center.lat + latRadius * Math.cos(angle),
      center.lng + lngRadius * Math.sin(angle),
    )
  })
}

function showListings() {
  if (!listingMarkers) return
  listingMarkers.clearLayers()
  const listings = nearbySampleListings(discoveryCenter, props.radius)
  for (const listing of listings) {
    L.marker(listing.position, {
      icon: listingIcon(listing),
      interactive: false,
      keyboard: false,
    }).addTo(listingMarkers)
  }
  emit('listingsShown', listings.length)
}

// Runs only for a new location or radius, never after the user pans or zooms, so manual
// exploration is not undone.
function setDiscoveryArea(center: L.LatLng) {
  if (!map || !outsideShade || !discoveryCircle) return
  discoveryCenter = center
  const ring = circleRing(center, props.radius)
  outsideShade.setLatLngs([WORLD, ring])
  discoveryCircle.setLatLngs(ring)
  showListings()
  map.fitBounds(center.toBounds(props.radius * 2), { padding: FIT_PADDING })
}

function showDiscoveryArea(position: GeolocationPosition) {
  // A pending geolocation request cannot be cancelled, so it may resolve after unmount.
  if (!map) return

  setDiscoveryArea(L.latLng(position.coords.latitude, position.coords.longitude))
  status.value = 'located'
}

function showLocationError(error: GeolocationPositionError) {
  if (!map) return

  if (error.code === error.PERMISSION_DENIED) status.value = 'denied'
  else if (error.code === error.TIMEOUT) status.value = 'timeout'
  else status.value = 'unavailable'
}

watch(
  () => props.radius,
  () => setDiscoveryArea(discoveryCenter),
)

onMounted(() => {
  if (!container.value) return

  map = L.map(container.value)
  // OSM tile usage policy: single host without subdomains, max zoom 19, visible attribution.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: MAX_ZOOM,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map)
  // Non-interactive, so drags and zooms pass through both layers to the map.
  outsideShade = L.polygon([], {
    interactive: false,
    stroke: false,
    className: 'discovery-shade',
  }).addTo(map)
  discoveryCircle = L.polygon([], {
    interactive: false,
    fill: false,
    className: 'discovery-circle',
  }).addTo(map)
  listingMarkers = L.layerGroup().addTo(map)
  setDiscoveryArea(discoveryCenter)

  if (!('geolocation' in navigator)) {
    status.value = 'unsupported'
    return
  }
  navigator.geolocation.getCurrentPosition(
    showDiscoveryArea,
    showLocationError,
    GEOLOCATION_OPTIONS,
  )
})

onBeforeUnmount(() => {
  map?.remove()
  map = undefined
  outsideShade = undefined
  discoveryCircle = undefined
  listingMarkers = undefined
})
</script>

<template>
  <div class="discovery">
    <div ref="container" class="discovery-map" role="region" aria-label="Map"></div>
    <!-- Cloned into markers, which Leaflet creates outside Vue's rendering. -->
    <span hidden>
      <span ref="itemIcon"><PackageIcon :size="16" aria-hidden="true" /></span>
      <span ref="groupIcon"><GiftIcon :size="16" aria-hidden="true" /></span>
    </span>
    <!-- Always rendered so screen readers announce status changes; once located there is no
      fallback to point out, so the text stays available only to assistive tech. -->
    <p role="status" :class="status === 'located' ? 'visually-hidden' : 'location-notice'">
      {{ message }}
    </p>
  </div>
</template>

<style scoped>
.discovery {
  position: relative;
  display: grid;
}

/* Contains Leaflet's pane and control z-indexes so the notice can sit above them. */
.discovery-map {
  isolation: isolate;
  background: var(--color-canvas);
}

/* CSS overrides the SVG attributes Leaflet sets, so these layers can use the colour tokens. */
.discovery-map :deep(.discovery-shade) {
  fill: var(--color-muted);
  fill-opacity: 0.2;
}

.discovery-map :deep(.discovery-circle) {
  stroke: var(--color-marker-item);
  stroke-opacity: 0.6;
  stroke-width: 2;
  stroke-dasharray: 6 6;
}

/* Leaflet creates marker elements outside this template, so they need :deep(). Shape, icon and
   colour tell items (circle) from surprise groups (square). */
.discovery-map :deep(.listing-marker) {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border: 2px solid var(--color-surface);
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
}

.discovery-map :deep(.listing-marker-item) {
  color: var(--color-surface);
  background: var(--color-marker-item);
  border-radius: 50%;
}

.discovery-map :deep(.listing-marker-group) {
  color: var(--color-surface);
  background: var(--color-marker-group);
  border-radius: 0.5rem;
}

/* Number of objects in the group, not a listing count. */
.discovery-map :deep(.listing-count-badge) {
  position: absolute;
  top: -0.5rem;
  right: -0.5rem;
  min-width: 1rem;
  height: 1rem;
  padding: 0 0.1875rem;
  font-size: 0.625rem;
  font-weight: 700;
  line-height: 1rem;
  text-align: center;
  color: var(--color-marker-group);
  background: var(--color-surface);
  border-radius: 0.5rem;
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.35);
}

/* To the right, clear of the count badge on the top-right corner. */
.discovery-map :deep(.listing-age) {
  position: absolute;
  top: 50%;
  left: calc(100% + 0.625rem);
  padding: 0.0625rem 0.375rem;
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 1.3;
  color: var(--color-ink);
  white-space: nowrap;
  background: rgb(255 255 255 / 0.92);
  border-radius: 0.25rem;
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.25);
  transform: translateY(-50%);
}

/* Plays when an item marker is created (on load, location or radius change), not continuously. */
@media (prefers-reduced-motion: no-preference) {
  .discovery-map :deep(.listing-marker-item::after) {
    position: absolute;
    inset: -2px;
    content: '';
    border: 2px solid var(--color-marker-item);
    border-radius: 50%;
    opacity: 0;
    animation: listing-pulse 0.8s ease-out 2;
  }
}

@keyframes listing-pulse {
  from {
    opacity: 0.8;
    transform: scale(1);
  }

  to {
    opacity: 0;
    transform: scale(1.8);
  }
}

/* Top-right keeps it clear of the zoom control (top-left) and attribution (bottom-right). */
.location-notice {
  position: absolute;
  top: 0.625rem;
  right: 0.625rem;
  z-index: 1;
  max-width: min(24rem, calc(100% - 4.5rem));
  margin: 0;
  padding: 0.375rem 0.625rem;
  font-size: 0.875rem;
  color: var(--color-ink);
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
}
</style>
