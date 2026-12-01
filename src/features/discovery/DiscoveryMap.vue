<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import * as L from 'leaflet'
import {
  BookmarkCheckIcon,
  BookmarkIcon,
  ClockIcon,
  ExternalLinkIcon,
  GiftIcon,
  MapPinIcon,
  PackageIcon,
  UserIcon,
} from '@lucide/vue'
import 'leaflet/dist/leaflet.css'
import type { DiscoveryRadius } from './discoveryRadius'
import type { ListingItem, Posting } from './listing'
import { nearbySamplePostings } from './sampleListings'
import { isPostingSaved, toggleSavedPosting } from './savedPostings'

const props = defineProps<{
  radius: DiscoveryRadius
}>()

const emit = defineEmits<{
  postingsShown: [count: number]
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

type IconName = 'item' | 'group' | 'age' | 'distance' | 'poster' | 'save' | 'saved' | 'external'

const container = useTemplateRef<HTMLDivElement>('container')
const icons = useTemplateRef<HTMLSpanElement>('icons')
const status = ref<LocationStatus>('locating')
const message = computed(() => STATUS_MESSAGES[status.value])

// OSM tile usage policy maximum.
const MAX_ZOOM = 19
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
const DAY = 86_400_000
const ITEM_NAMES = new Intl.ListFormat('en', { type: 'conjunction' })

// Kept outside Vue reactivity: proxying Leaflet's internal objects breaks identity checks
// and adds overhead for no benefit.
let map: L.Map | undefined
let outsideShade: L.Polygon | undefined
let discoveryCircle: L.Polygon | undefined
let listingMarkers: L.LayerGroup | undefined
// One shared hover preview; it is non-interactive, so it can close as soon as the pointer leaves.
let hoverPreview: L.Tooltip | undefined
let canHover = false
let discoveryCenter = L.latLng(DEVELOPMENT_CENTER)
let markerSize = 0
// Previews point at the marker's top edge. Leaflet reads this point each time it positions a
// preview, so updating it in place follows the marker size.
const previewAnchor = L.point(0, 0)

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

// Marker and preview content is built with DOM APIs rather than HTML strings, so listing titles and
// poster names are never parsed as HTML.
function listingIcon(posting: Posting) {
  const marker = document.createElement('span')
  marker.append(icon(posting.kind === 'items' ? 'item' : 'group'))

  if (posting.kind === 'items') {
    marker.className = 'listing-marker listing-marker-item'
  } else {
    marker.className = 'listing-marker listing-marker-group'
    if (posting.count !== undefined) {
      const badge = document.createElement('span')
      badge.className = 'listing-count-badge'
      badge.textContent = String(posting.count)
      marker.append(badge)
    }
  }

  const days = daysSince(posting.createdAt)
  const age = document.createElement('span')
  age.className = 'listing-age'
  age.textContent = days === 0 ? 'Today' : `${days}d ago`
  marker.append(age)
  return L.divIcon({
    html: marker,
    className: 'listing-icon',
    // Unset so CSS sizes and centres the icon; see resizeMarkers.
    iconSize: undefined,
    popupAnchor: previewAnchor,
  })
}

function markerLabel(posting: Posting) {
  const posted = `posted ${postingAge(posting.createdAt)}`
  if (posting.kind === 'surprise_group') {
    return `Demo surprise group: ${posting.title}${countText(posting.count, ', ')}, ${posted}`
  }
  const [item, ...others] = posting.items
  if (others.length === 0) return `Demo item: ${item.title}, ${posted}`
  return `Demo items, ${itemCountText(posting.items.length)}: ${itemNames(posting.items)}, ${posted}`
}

function itemNames(items: ListingItem[]) {
  return ITEM_NAMES.format(items.map((item) => item.title))
}

// Also the selected preview's accessible name.
function previewTitle(posting: Posting) {
  if (posting.kind === 'surprise_group') return posting.title
  const [item, ...others] = posting.items
  return others.length === 0 ? item.title : itemCountText(posting.items.length)
}

function itemCountText(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'}`
}

function countText(count: number | undefined, prefix = '') {
  if (count === undefined) return ''
  return `${prefix}${count} ${count === 1 ? 'object' : 'objects'}`
}

function postingAge(date: Date) {
  const days = daysSince(date)
  if (days === 0) return 'today'
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

// Only a rounded distance from the discovery centre: the preview says roughly where an object is
// without suggesting a pickup address.
function approximateLocation(position: L.LatLngLiteral) {
  const meters = discoveryCenter.distanceTo(position)
  const distance =
    meters < 950
      ? `${Math.max(100, Math.round(meters / 100) * 100)} m`
      : `${(meters / 1000).toFixed(1)} km`
  const from = status.value === 'located' ? 'from you' : "from the search area's centre"
  return `About ${distance} ${from}`
}

function listingPreview(posting: Posting) {
  const preview = document.createElement('div')
  preview.className = 'listing-preview'

  const type = document.createElement('p')
  if (posting.kind === 'items') {
    type.className = 'listing-preview-type listing-preview-type-item'
    type.textContent = posting.items.length === 1 ? 'Demo item' : 'Demo items'
  } else {
    type.className = 'listing-preview-type listing-preview-type-group'
    type.textContent = 'Demo surprise group'
  }

  const title = document.createElement('h2')
  title.className = 'listing-preview-title'
  title.textContent = previewTitle(posting)
  preview.append(type, title)

  if (posting.kind === 'items' && posting.items.length > 1) {
    const names = document.createElement('ul')
    names.className = 'listing-preview-items'
    for (const item of posting.items) {
      const name = document.createElement('li')
      name.textContent = item.title
      names.append(name)
    }
    preview.append(names)
  }

  // Only the count the poster gave; a surprise group's contents are unknown.
  if (posting.kind === 'surprise_group') {
    const count = document.createElement('p')
    count.className = 'listing-preview-count'
    count.textContent = surpriseCountText(posting.count)
    preview.append(count)
  }

  preview.append(postingFacts(posting), postingActions(posting))
  return preview
}

function surpriseCountText(count: number | undefined) {
  return count === undefined ? 'Count unknown' : countText(count)
}

function postingFacts(posting: Posting) {
  const facts: [IconName, string][] = [
    ['age', `Posted ${postingAge(posting.createdAt)}`],
    ['distance', approximateLocation(posting.position)],
    ['poster', posting.posterName ? `Offered by ${posting.posterName}` : 'Offered anonymously'],
  ]
  const list = document.createElement('ul')
  list.className = 'listing-facts'
  for (const [name, text] of facts) {
    const fact = document.createElement('li')
    fact.append(icon(name), text)
    list.append(fact)
  }
  return list
}

// Coordinates only: the map app shows the point without the app claiming an address for it.
function googleMapsUrl({ lat, lng }: L.LatLngLiteral) {
  const url = new URL('https://www.google.com/maps/search/')
  url.searchParams.set('api', '1')
  url.searchParams.set('query', `${lat.toFixed(6)},${lng.toFixed(6)}`)
  return url.href
}

function postingActions(posting: Posting) {
  const actions = document.createElement('div')
  actions.className = 'listing-actions'

  const save = document.createElement('button')
  save.type = 'button'
  save.className = 'listing-action listing-action-save'
  const saveStatus = document.createElement('p')
  saveStatus.className = 'listing-note'
  saveStatus.setAttribute('role', 'status')
  const showSaved = (saved: boolean, changed: boolean) => {
    save.replaceChildren(icon(saved ? 'saved' : 'save'), saved ? 'Saved' : 'Save posting')
    save.classList.toggle('is-saved', saved)
    if (saved) saveStatus.textContent = 'Saved in this browser only.'
    else saveStatus.textContent = changed ? 'Removed from saved postings.' : ''
  }
  showSaved(isPostingSaved(posting.id), false)
  save.addEventListener('click', () => showSaved(toggleSavedPosting(posting.id), true))

  const directions = document.createElement('a')
  directions.className = 'listing-action'
  directions.href = googleMapsUrl(posting.position)
  directions.target = '_blank'
  directions.rel = 'noopener noreferrer'
  const newTab = document.createElement('span')
  newTab.className = 'visually-hidden'
  newTab.textContent = ' (opens in a new tab)'
  directions.append(icon('external'), 'Open in Google Maps', newTab)

  const demoNote = document.createElement('p')
  demoNote.className = 'listing-note'
  demoNote.textContent = 'Demo coordinates, not a real pickup location.'

  actions.append(save, directions, saveStatus, demoNote)
  return actions
}

// Hover summarises a posting without item names or actions; selection shows the full preview.
function hoverCard(posting: Posting) {
  const card = document.createElement('div')
  card.className = 'listing-card'
  const summary = document.createElement('p')
  if (posting.kind === 'items') {
    summary.className = 'listing-card-summary listing-preview-type-item'
    summary.textContent = itemCountText(posting.items.length)
  } else {
    summary.className = 'listing-card-summary listing-preview-type-group'
    summary.textContent = `Surprise group · ${surpriseCountText(posting.count)}`
  }
  card.append(summary, postingFacts(posting))
  return card
}

function showHoverPreview(marker: L.Marker, posting: Posting) {
  if (!map || !hoverPreview || !canHover || marker.isPopupOpen()) return
  hoverPreview.setLatLng(marker.getLatLng()).setContent(hoverCard(posting)).openOn(map)
  // A visual shortcut only; the marker's label and the selected preview carry the same information.
  hoverPreview.getElement()?.setAttribute('aria-hidden', 'true')
}

function listingMarker(posting: Posting) {
  const marker = L.marker(posting.position, { icon: listingIcon(posting), keyboard: true })
  // A function, so the posting age is current whenever the preview opens.
  marker.bindPopup(() => listingPreview(posting), POPUP_OPTIONS)
  marker.on({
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
  // Removing a marker closes its popup, but not the hover preview the pointer may have left open.
  hoverPreview?.close()
  listingMarkers.clearLayers()
  const postings = nearbySamplePostings(discoveryCenter, props.radius)
  for (const posting of postings) {
    // Leaflet creates the marker's element, with role="button" and tabindex, only once it is added.
    const button = listingMarker(posting).addTo(listingMarkers).getElement()
    button?.setAttribute('aria-label', markerLabel(posting))
    button?.setAttribute('aria-expanded', 'false')
  }
  emit('postingsShown', postings.length)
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
  // Registered before any preview opens, so the anchor is updated before previews reposition.
  // `zoomanim` covers animated zooms, `zoom` the rest.
  map.on('zoomanim', ({ zoom }) => resizeMarkers(zoom))
  map.on('zoom', ({ target }) => resizeMarkers(target.getZoom()))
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
  map?.remove()
  map = undefined
  outsideShade = undefined
  discoveryCircle = undefined
  listingMarkers = undefined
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
      <GiftIcon data-icon="group" :size="16" aria-hidden="true" />
      <ClockIcon data-icon="age" :size="14" aria-hidden="true" />
      <MapPinIcon data-icon="distance" :size="14" aria-hidden="true" />
      <UserIcon data-icon="poster" :size="14" aria-hidden="true" />
      <BookmarkIcon data-icon="save" :size="16" aria-hidden="true" />
      <BookmarkCheckIcon data-icon="saved" :size="16" aria-hidden="true" />
      <ExternalLinkIcon data-icon="external" :size="16" aria-hidden="true" />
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

/* Shape, icon and colour tell items (circle) from surprise groups (square). */
.discovery-map :deep(.listing-marker) {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border: 2px solid var(--color-surface);
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
}

.discovery-map :deep(.listing-marker > svg) {
  width: 53%;
  height: 53%;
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

/* Hover card (tooltip) and selected preview (popup). */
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
}

.discovery-map :deep(.listing-preview-type-item) {
  color: var(--color-marker-item);
}

.discovery-map :deep(.listing-preview-type-group) {
  color: var(--color-marker-group);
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

.discovery-map :deep(.listing-preview-count) {
  margin: 0 0 0.5rem;
  font-weight: 600;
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

.discovery-map :deep(.listing-action-save.is-saved) {
  color: var(--color-surface);
  background: var(--color-marker-item);
}

.discovery-map :deep(.listing-action-save.is-saved:hover) {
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
