<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import * as L from 'leaflet'
import {
  BookmarkCheckIcon,
  BookmarkIcon,
  ClockIcon,
  ExternalLinkIcon,
  MapPinIcon,
  PackageIcon,
  SignpostIcon,
  UserIcon,
} from '@lucide/vue'
import 'leaflet/dist/leaflet.css'
import { addOsmTiles, DEVELOPMENT_CENTER } from '@/components/map/mapDefaults'
import { supabase } from '@/supabase'
import type { DiscoveryRadius } from './discoveryRadius'
import { fetchNearbyPostings, type Posting } from './listing'
import {
  hoverCard,
  markerContent,
  markerLabel,
  postingPreview,
  previewTitle,
  type IconName,
} from './postingPreview'

const props = defineProps<{
  radius: DiscoveryRadius
  search: string
}>()

const emit = defineEmits<{
  // Undefined while no result is shown: loading, failed or not configured.
  postingsShown: [count: number | undefined]
}>()

// Coarse positioning is enough for a discovery area of a few kilometres and resolves faster than
// GPS. A position up to five minutes old is still useful at this scale. The timeout only counts
// after permission is granted, so an unanswered prompt leaves the status at 'locating'.
const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 10_000,
  maximumAge: 5 * 60_000,
}

type LocationStatus =
  'locating' | 'located' | 'moved' | 'unsupported' | 'denied' | 'unavailable' | 'timeout'

// About the search area rather than the visible map, so it stays true after the visitor pans.
const FALLBACK_NOTE =
  'The search area is centred on Mannheim (development default), not on your location.'

const STATUS_MESSAGES: Record<LocationStatus, string> = {
  locating: `Waiting for your location. ${FALLBACK_NOTE}`,
  located: 'Map centred on your location.',
  moved: `You moved the map before your location arrived, so it isn't used. ${FALLBACK_NOTE}`,
  unsupported: `This browser does not support location access. ${FALLBACK_NOTE}`,
  denied: `Location access was not allowed. ${FALLBACK_NOTE}`,
  unavailable: `Your location could not be determined. ${FALLBACK_NOTE}`,
  timeout: `Finding your location took too long. ${FALLBACK_NOTE}`,
}

type ListingsState =
  { status: 'unconfigured' | 'loading' | 'failed' } | { status: 'loaded'; postings: Posting[] }

const LISTINGS_MESSAGES: Record<Exclude<ListingsState['status'], 'loaded'>, string> = {
  unconfigured:
    'Free items can’t be shown: this copy of VerschenkMap isn’t connected to a Supabase project.',
  loading: 'Loading free items…',
  failed: 'Free items couldn’t be loaded. Check your connection and try again.',
}

const container = useTemplateRef<HTMLDivElement>('container')
const icons = useTemplateRef<HTMLSpanElement>('icons')
const status = ref<LocationStatus>('locating')
const message = computed(() => STATUS_MESSAGES[status.value])
const listings = shallowRef<ListingsState>({ status: supabase ? 'loading' : 'unconfigured' })
const normalizedSearch = computed(() => props.search.trim().toLowerCase())
// The search filters the fetched postings locally, so typing never sends a request. A posting
// matches, with all its items, when any of its items does.
const matchingPostings = computed(() => {
  const state = listings.value
  if (state.status !== 'loaded') return []
  const text = normalizedSearch.value
  if (!text) return state.postings
  return state.postings.filter(({ items }) =>
    items.some(
      ({ title, description }) =>
        title.toLowerCase().includes(text) || description?.toLowerCase().includes(text),
    ),
  )
})
const listingsMessage = computed(() => {
  const state = listings.value
  if (state.status !== 'loaded') return LISTINGS_MESSAGES[state.status]
  return state.postings.length === 0 ? 'No free items in this area right now.' : ''
})
// Only in a loaded area with postings, where no other listings message applies. Not announced: it
// changes with every keystroke, while the header's count already announces each change in the
// number of matches.
const searchFeedback = computed(() => {
  if (listingsMessage.value || !normalizedSearch.value) return ''
  const count = matchingPostings.value.length
  const search = `your search “${props.search.trim()}”.`
  if (count === 0) return `No postings match ${search}`
  return `${count} ${count === 1 ? 'posting matches' : 'postings match'} ${search}`
})

const POPUP_OPTIONS: L.PopupOptions = { className: 'listing-popup', minWidth: 240, maxWidth: 260 }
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

// Kept outside Vue reactivity: proxying Leaflet's internal objects breaks identity checks
// and adds overhead for no benefit.
let map: L.Map | undefined
let outsideShade: L.Polygon | undefined
let discoveryCircle: L.Polygon | undefined
let listingMarkers: L.LayerGroup | undefined
// One marker per loaded posting, by posting id, whether or not the search currently shows it.
let markers = new Map<string, L.Marker>()
// One shared hover preview; it is non-interactive, so it can close as soon as the pointer leaves.
let hoverPreview: L.Tooltip | undefined
let canHover = false
let discoveryCenter = L.latLng(DEVELOPMENT_CENTER)
let markerSize = 0
// Previews point at the marker's top edge. Leaflet reads this point each time it positions a
// preview, so updating it in place follows the marker size.
const previewAnchor = L.point(0, 0)
// The nearby_postings request in flight, aborted when a newer one starts or the map unmounts.
let listingsRequest: AbortController | undefined
// Set while setDiscoveryArea's fitBounds runs, so its zoom isn't taken for the visitor's. An
// animated fit starts zooming a frame later, so this lasts until the fit's moveend.
let fittingArea = false

// Larger markers at street level, in a few steps rather than continuous scaling.
function markerSizeAt(zoom: number) {
  if (zoom >= 18) return 42
  if (zoom >= 16) return 36
  return 30
}

// Markers are sized through CSS, so resizing never recreates them and their ARIA state and focus
// survive.
function resizeMarkers(zoom: number) {
  const size = markerSizeAt(zoom)
  if (!map || size === markerSize) return
  markerSize = size
  map.getContainer().style.setProperty('--marker-size', `${size}px`)
  previewAnchor.y = -size / 2
}

function icon(name: IconName) {
  return icons.value?.querySelector(`[data-icon="${name}"]`)?.cloneNode(true) ?? ''
}

function listingIcon(posting: Posting) {
  return L.divIcon({
    html: markerContent(posting, icon),
    className: 'listing-icon',
    // Unset so CSS sizes and centres the icon; see resizeMarkers.
    iconSize: undefined,
    popupAnchor: previewAnchor,
  })
}

// Rounded, since the discovery centre is itself approximate; the marker shows the exact spot.
function approximateLocation(position: L.LatLngLiteral) {
  const meters = discoveryCenter.distanceTo(position)
  const from = status.value === 'located' ? 'from you' : "from the search area's centre"
  // Rounded to 100 m, a posting a few metres away would read "About 100 m".
  if (meters < 100) return `Less than 100 m ${from}`
  const distance =
    meters < 950 ? `${Math.round(meters / 100) * 100} m` : `${(meters / 1000).toFixed(1)} km`
  return `About ${distance} ${from}`
}

function showHoverPreview(marker: L.Marker, posting: Posting) {
  if (!map || !hoverPreview || !canHover || marker.isPopupOpen()) return
  const card = hoverCard(posting, approximateLocation(posting.position), icon)
  hoverPreview.setLatLng(marker.getLatLng()).setContent(card).openOn(map)
  // A visual shortcut only; the marker's label and the selected preview carry the same information.
  hoverPreview.getElement()?.setAttribute('aria-hidden', 'true')
}

function listingMarker(posting: Posting) {
  const marker = L.marker(posting.position, { icon: listingIcon(posting), keyboard: true })
  // A function, so the posting age is current whenever the preview opens.
  marker.bindPopup(
    () => postingPreview(posting, approximateLocation(posting.position), icon),
    POPUP_OPTIONS,
  )
  marker.on({
    // Leaflet creates the marker's element, with role="button" and tabindex, only once the marker
    // is on a map that has a view, so it doesn't exist before this event.
    add: () => {
      const button = marker.getElement()
      button?.setAttribute('aria-label', markerLabel(posting))
      button?.setAttribute('aria-expanded', 'false')
    },
    mouseover: () => showHoverPreview(marker, posting),
    mouseout: () => hoverPreview?.close(),
    // Leaflet opens popups with Enter only; buttons also activate with Space.
    keydown: ({ originalEvent }) => {
      if (originalEvent.key !== ' ') return
      originalEvent.preventDefault()
      marker.togglePopup()
    },
    popupopen: ({ popup }) => {
      hoverPreview?.close()
      const button = marker.getElement()
      button?.setAttribute('aria-expanded', 'true')
      const container = popup.getElement()
      if (!container) return
      container.setAttribute('role', 'dialog')
      container.setAttribute('aria-label', previewTitle(posting))
      container.tabIndex = -1
      // Selecting a marker leaves focus on it; moving focus into the preview lets screen readers
      // read it and keeps Tab order next to the close button. preventScroll stops the browser
      // from scrolling Leaflet's overflow-hidden container.
      if (document.activeElement === button) container.focus({ preventScroll: true })
    },
    popupclose: ({ popup }) => {
      const button = marker.getElement()
      button?.setAttribute('aria-expanded', 'false')
      // Closing from inside the preview (close button or Escape) would otherwise drop focus to
      // the page. Leaflet fades the popup out, so it is still in the DOM here.
      if (popup.getElement()?.contains(document.activeElement)) {
        button?.focus({ preventScroll: true })
      }
    },
  })
  return marker
}

// Leaflet closes popups on Escape only while the map container itself has focus, not a marker or
// the preview.
function closePreview() {
  map?.closePopup()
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

// Markers that still match stay on the map, so their open preview and focus survive typing.
function showMatchingMarkers(matching: Posting[]) {
  if (!listingMarkers) return
  const shown = new Set(matching.map((posting) => posting.id))
  for (const [id, marker] of markers) {
    if (shown.has(id)) {
      listingMarkers.addLayer(marker)
    } else if (listingMarkers.hasLayer(marker)) {
      // Removing a marker closes its popup, but not the hover preview the pointer may have left on it.
      hoverPreview?.close()
      listingMarkers.removeLayer(marker)
    }
  }
  // Emitted from the same list the markers come from, so the header counts what the map shows.
  emit('postingsShown', listings.value.status === 'loaded' ? matching.length : undefined)
}

// Markers of the previous area are removed at once, so the map and the count never show postings
// from a different area or radius than the one requested.
async function showListings() {
  if (!listingMarkers) return
  hoverPreview?.close()
  listingMarkers.clearLayers()
  markers = new Map()
  listingsRequest?.abort()
  listingsRequest = undefined
  if (!supabase) return

  const request = new AbortController()
  listingsRequest = request
  listings.value = { status: 'loading' }
  let postings: Posting[]
  try {
    postings = await fetchNearbyPostings(discoveryCenter, props.radius, request.signal)
  } catch {
    if (request === listingsRequest) listings.value = { status: 'failed' }
    return
  }
  // A newer area or radius, or unmounting, replaced this request.
  if (request !== listingsRequest || !listingMarkers) return
  listingsRequest = undefined
  markers = new Map(postings.map((posting) => [posting.id, listingMarker(posting)]))
  listings.value = { status: 'loaded', postings }
}

// The button disappears while loading, so focus moves to the map, where the results appear.
function retryListings() {
  container.value?.focus({ preventScroll: true })
  void showListings()
}

// Runs only for a new location or radius, never after the user pans or zooms, so manual
// exploration is not undone and panning or zooming never fetches postings.
function setDiscoveryArea(center: L.LatLng) {
  if (!map || !outsideShade || !discoveryCircle) return
  discoveryCenter = center
  const ring = circleRing(center, props.radius)
  outsideShade.setLatLngs([WORLD, ring])
  discoveryCircle.setLatLngs(ring)
  void showListings()
  fittingArea = true
  map.fitBounds(center.toBounds(props.radius * 2), { padding: FIT_PADDING })
}

// The visitor's own drag, zoom or arrow-key pan while their location is pending. A late location
// would otherwise refit the map and undo where they moved it, so it is no longer used.
function stopLocating() {
  if (status.value === 'locating') status.value = 'moved'
}

// A pending geolocation request cannot be cancelled, so it may resolve after unmount or after
// stopLocating; both callbacks only act while the status is still 'locating'.
function showDiscoveryArea(position: GeolocationPosition) {
  if (!map || status.value !== 'locating') return

  setDiscoveryArea(L.latLng(position.coords.latitude, position.coords.longitude))
  status.value = 'located'
}

function showLocationError(error: GeolocationPositionError) {
  if (!map || status.value !== 'locating') return

  if (error.code === error.PERMISSION_DENIED) status.value = 'denied'
  else if (error.code === error.TIMEOUT) status.value = 'timeout'
  else status.value = 'unavailable'
}

watch(
  () => props.radius,
  () => setDiscoveryArea(discoveryCenter),
)

watch(matchingPostings, showMatchingMarkers)

onMounted(() => {
  if (!container.value) return

  map = L.map(container.value)
  addOsmTiles(map)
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
  // Registered before any preview opens, so the anchor is updated before previews reposition.
  // `zoomanim` covers animated zooms, `zoom` the rest.
  map.on('zoomanim', ({ zoom }) => resizeMarkers(zoom))
  map.on('zoom', ({ target }) => resizeMarkers(target.getZoom()))
  // Only drags, zooms and arrow-key pans count as the visitor's navigation. movestart isn't used,
  // because resizing the map fires it too.
  map.on('dragstart', stopLocating)
  map.on('zoomstart', () => {
    if (!fittingArea) stopLocating()
  })
  map.on('moveend', () => (fittingArea = false))
  map.on('keydown', ({ originalEvent }) => {
    if (originalEvent.key.startsWith('Arrow')) stopLocating()
  })
  hoverPreview = L.tooltip({
    direction: 'top',
    offset: previewAnchor,
    opacity: 1,
    className: 'listing-tooltip',
  })
  // Touch screens emulate hover on tap, which would flash the hover preview before the popup.
  canHover = window.matchMedia('(hover: hover)').matches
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
  listingsRequest?.abort()
  listingsRequest = undefined
  map?.remove()
  map = undefined
  outsideShade = undefined
  discoveryCircle = undefined
  listingMarkers = undefined
  markers = new Map()
  hoverPreview = undefined
})
</script>

<template>
  <div class="discovery">
    <div
      ref="container"
      class="discovery-map"
      role="region"
      aria-label="Map"
      @keydown.esc="closePreview"
    ></div>
    <!-- Cloned into markers and previews, which Leaflet creates outside Vue's rendering. -->
    <span ref="icons" hidden>
      <PackageIcon data-icon="item" :size="16" aria-hidden="true" />
      <ClockIcon data-icon="age" :size="14" aria-hidden="true" />
      <MapPinIcon data-icon="distance" :size="14" aria-hidden="true" />
      <SignpostIcon data-icon="address" :size="14" aria-hidden="true" />
      <UserIcon data-icon="poster" :size="14" aria-hidden="true" />
      <BookmarkIcon data-icon="save" :size="16" aria-hidden="true" />
      <BookmarkCheckIcon data-icon="saved" :size="16" aria-hidden="true" />
      <ExternalLinkIcon data-icon="external" :size="16" aria-hidden="true" />
    </span>
    <div class="map-notices">
      <!-- Always rendered so screen readers announce status changes; once located there is no
        fallback to point out, so the text stays available only to assistive tech. -->
      <p role="status" :class="status === 'located' ? 'visually-hidden' : 'map-notice'">
        {{ message }}
      </p>
      <div :class="{ 'map-notice': listingsMessage || searchFeedback }">
        <p class="listings-message" role="status">{{ listingsMessage }}</p>
        <p v-if="searchFeedback" class="listings-message">{{ searchFeedback }}</p>
        <button
          v-if="listings.status === 'failed'"
          class="button notice-action"
          type="button"
          @click="retryListings"
        >
          Try again
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.discovery {
  position: relative;
  display: grid;
}

/* Contains Leaflet's pane and control z-indexes so the notice can sit above them. */
.discovery-map {
  --marker-size: 30px;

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

/* Leaflet creates marker elements outside this template, so they need :deep(). Negative margins
   centre the icon on its position, as Leaflet's iconSize would. */
.discovery-map :deep(.listing-icon) {
  width: var(--marker-size);
  height: var(--marker-size);
  margin: calc(var(--marker-size) / -2) 0 0 calc(var(--marker-size) / -2);
}

.discovery-map :deep(.listing-marker) {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  color: var(--color-surface);
  background: var(--color-marker-item);
  border: 2px solid var(--color-surface);
  border-radius: 50%;
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
}

.discovery-map :deep(.listing-marker > svg) {
  width: 53%;
  height: 53%;
}

/* To the right of the marker, so it never covers the icon. */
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

/* Hover card (tooltip) and selected preview (popup), built by postingPreview.ts. */
.discovery-map :deep(.listing-card),
.discovery-map :deep(.listing-preview) {
  font-size: 0.8125rem;
  line-height: 1.4;
  color: var(--color-ink);
}

.discovery-map :deep(.listing-card-summary) {
  margin: 0 0 0.25rem;
  font-size: 0.875rem;
  font-weight: 700;
  color: var(--color-marker-item);
}

.discovery-map :deep(.listing-facts) {
  display: grid;
  gap: 0.125rem;
  margin: 0;
  padding: 0;
  color: var(--color-muted);
  list-style: none;
}

.discovery-map :deep(.listing-facts li) {
  display: flex;
  gap: 0.375rem;
  align-items: flex-start;
}

/* Aligns the 14px icon with the first line of text. */
.discovery-map :deep(.listing-facts svg) {
  flex-shrink: 0;
  margin-top: 0.125rem;
}

/* Scrolls on short screens; Leaflet keeps wheel and touch scrolling here from moving the map. */
.discovery-map :deep(.listing-preview) {
  max-height: min(26rem, 55dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.discovery-map :deep(.listing-preview-type) {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 700;
  color: var(--color-marker-item);
}

.discovery-map :deep(.listing-preview-title) {
  margin: 0.125rem 0 0.375rem;
  font-size: 1.0625rem;
  line-height: 1.3;
}

.discovery-map :deep(.listing-preview-items) {
  margin: 0 0 0.5rem;
  padding-left: 1.125rem;
}

.discovery-map :deep(.listing-preview-items li + li) {
  margin-top: 0.5rem;
}

.discovery-map :deep(.listing-item-title) {
  margin: 0;
  font-weight: 600;
}

/* A fixed shape, so the preview has its final size before a photo loads and Leaflet pans the map
   to fit it correctly. */
.discovery-map :deep(.listing-photo) {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  margin: 0.25rem 0 0.375rem;
  object-fit: cover;
  background: var(--color-sidebar);
  border-radius: 0.375rem;
}

.discovery-map :deep(.listing-item-description) {
  margin: 0 0 0.5rem;
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.discovery-map :deep(.listing-preview .listing-facts) {
  padding-top: 0.5rem;
  border-top: 1px solid var(--color-line);
}

.discovery-map :deep(.listing-actions) {
  margin-top: 0.75rem;
}

/* Overrides Leaflet's popup link colour. 2.75rem matches the header's touch targets. */
.discovery-map :deep(.listing-action) {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-ink);
  text-decoration: none;
  cursor: pointer;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
}

.discovery-map :deep(.listing-action + .listing-action) {
  margin-top: 0.5rem;
}

.discovery-map :deep(.listing-action:hover) {
  background: var(--color-sidebar);
}

.discovery-map :deep(.listing-action:focus-visible) {
  outline: 2px solid var(--color-ink);
  outline-offset: 2px;
}

.discovery-map :deep(.listing-action-save) {
  color: var(--color-marker-item);
  border-color: var(--color-marker-item);
}

.discovery-map :deep(.listing-action-save[aria-pressed='true']) {
  color: var(--color-surface);
  background: var(--color-marker-item);
}

.discovery-map :deep(.listing-action-save[aria-pressed='true']:hover) {
  background: color-mix(in srgb, var(--color-marker-item) 85%, black);
}

/* An empty save status collapses into the next note's margin, so it adds no space. */
.discovery-map :deep(.listing-note) {
  margin: 0.375rem 0 0;
  font-size: 0.75rem;
  color: var(--color-muted);
}

/* Focus moves to the popup on selection; only keyboard focus needs a visible ring. */
.discovery-map :deep(.listing-popup:focus) {
  outline: none;
}

.discovery-map :deep(.listing-popup:focus-visible .leaflet-popup-content-wrapper) {
  outline: 2px solid var(--color-ink);
  outline-offset: 2px;
}

/* Leaflet tooltips default to a single unwrapped line. */
.discovery-map :deep(.listing-tooltip) {
  width: max-content;
  max-width: 16rem;
  padding: 0.5rem 0.75rem;
  white-space: normal;
  border-radius: 0.5rem;
}

/* Plays when a marker appears (new results, or shown again by the search), not continuously. */
@media (prefers-reduced-motion: no-preference) {
  .discovery-map :deep(.listing-marker::after) {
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

/* Top-right keeps them clear of the zoom control (top-left) and attribution (bottom-right). */
.map-notices {
  position: absolute;
  top: 0.625rem;
  right: 0.625rem;
  z-index: 1;
  display: grid;
  gap: 0.375rem;
  justify-items: end;
  max-width: min(24rem, calc(100% - 4.5rem));
}

.map-notice {
  margin: 0;
  padding: 0.375rem 0.625rem;
  font-size: 0.875rem;
  color: var(--color-ink);
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
}

/* Wraps long search text instead of widening the notice. */
.listings-message {
  margin: 0;
  overflow-wrap: anywhere;
}

.notice-action {
  margin-top: 0.375rem;
}
</style>
