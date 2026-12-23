<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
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
import { useAuthStore } from '@/features/auth/authStore'
import { supabase } from '@/supabase'
import { fetchOwnPostingIds, removesItem, reportCollection } from './collectionReport'
import { DEFAULT_DISCOVERY_RADIUS, type DiscoveryRadius } from './discoveryRadius'
import { fetchNearbyPostings, withoutItems, type ListingItem, type Posting } from './listing'
import MapToolbar from './MapToolbar.vue'
import {
  hoverCard,
  markerContent,
  markerLabel,
  postingPreview,
  previewTitle,
  reportMessage,
  reportTracker,
  type IconName,
  type PreviewOptions,
  type SaveChange,
  type SaveControl,
} from './postingPreview'
import { fetchSavedPostingIds, removeSavedPosting, savePosting } from './savedPostings'
import { unseenSaveAccount } from './unseenSave'

const props = defineProps<{
  search: string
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

const { currentUser } = storeToRefs(useAuthStore())
const router = useRouter()
const container = useTemplateRef<HTMLDivElement>('container')
const icons = useTemplateRef<HTMLSpanElement>('icons')
const radius = ref<DiscoveryRadius>(DEFAULT_DISCOVERY_RADIUS)
const canZoomIn = ref(true)
const canZoomOut = ref(true)
const status = ref<LocationStatus>('locating')
const message = computed(() => STATUS_MESSAGES[status.value])
const listings = shallowRef<ListingsState>({ status: supabase ? 'loading' : 'unconfigured' })
// The outcome of a report whose preview had closed by the time it was answered.
const reportNotice = ref('')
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
// From the same list as the markers, so the toolbar counts what the map shows.
const postingCount = computed(() =>
  listings.value.status === 'loaded' ? matchingPostings.value.length : undefined,
)
const listingsMessage = computed(() => {
  const state = listings.value
  if (state.status !== 'loaded') return LISTINGS_MESSAGES[state.status]
  return state.postings.length === 0 ? 'No free items in this area right now.' : ''
})
// Only in a loaded area with postings, where no other listings message applies. Not announced: it
// changes with every keystroke, while the toolbar's count already announces each change in the
// number of matches.
const searchFeedback = computed(() => {
  if (listingsMessage.value || !normalizedSearch.value) return ''
  if (matchingPostings.value.length > 0) return ''
  return `No postings match your search “${props.search.trim()}”.`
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
// Items reported, or found no longer listed, since the current read started. A read that started
// before a report was stored may still return its item, so they are removed from its results too.
const unlistedItems = new Set<string>()
const trackReport = reportTracker()
// The signed-in account's postings, whose previews offer no report. Until they load, or if they
// can't, the report is offered and report_collection refuses it.
let ownPostings: { userId: string; ids: Set<string> } | undefined
// The signed-in account's saved postings. `ids` stays undefined while they load, or if they can't,
// so their state is unknown rather than unsaved. Confirmed changes win over `ids`, which may come
// from a read that started before them.
type SavedIds = {
  userId: string
  ids?: Set<string>
  changes: Map<string, boolean>
  loaded: Promise<void>
}
let savedIds: SavedIds | undefined
// Saves and removals not answered yet, by account and posting, for previews reopened meanwhile.
const pendingSaves = new Map<string, SaveChange>()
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

function listedOnly(postings: Posting[]) {
  if (!unlistedItems.size) return postings
  return postings.flatMap((posting) => withoutItems(posting, unlistedItems) ?? [])
}

// The loaded postings by id. Markers read their posting here, since it loses items as they are
// reported.
const currentPostings = computed(() => {
  const state = listings.value
  return new Map(
    state.status === 'loaded' ? state.postings.map((posting) => [posting.id, posting]) : [],
  )
})

function currentPosting(posting: Posting) {
  return currentPostings.value.get(posting.id) ?? posting
}

// Updates the results without reading them again, so the map, radius and search stay as they are;
// the markers and the count follow from the results.
async function sendReport(
  userId: string,
  postingId: string,
  item: ListingItem,
  sendThanks: boolean,
) {
  const outcome = await reportCollection(userId, item.id, sendThanks)
  if (removesItem(outcome)) {
    unlistedItems.add(item.id)
    const state = listings.value
    if (state.status === 'loaded') {
      listings.value = { status: 'loaded', postings: listedOnly(state.postings) }
    }
  }
  await nextTick()
  // An open preview shows the outcome itself, and it is never shown to an account signed in since.
  if (!markers.get(postingId)?.isPopupOpen() && currentUser.value?.id === userId) {
    reportNotice.value = reportMessage(outcome, item, sendThanks)
  }
  return outcome
}

async function loadOwnPostings(userId: string | undefined) {
  ownPostings = undefined
  if (!userId) return
  try {
    const ids = await fetchOwnPostingIds(userId)
    if (currentUser.value?.id === userId) ownPostings = { userId, ids }
  } catch {}
}

function loadSavedIds(userId: string | undefined) {
  savedIds = undefined
  if (!userId) return
  const account: SavedIds = { userId, changes: new Map(), loaded: Promise.resolve() }
  account.loaded = fetchSavedPostingIds(userId).then(
    (ids) => {
      account.ids = ids
    },
    () => {},
  )
  savedIds = account
}

// Looked up each time: signing in again replaces the account's saved postings with a new read.
function savedAccount(userId: string) {
  return savedIds?.userId === userId ? savedIds : undefined
}

function saveControl(userId: string, postingId: string): SaveControl {
  const key = `${userId}/${postingId}`
  return {
    saved: () => {
      const account = savedAccount(userId)
      return account?.changes.get(postingId) ?? account?.ids?.has(postingId)
    },
    loaded: savedAccount(userId)?.loaded ?? Promise.resolve(),
    pending: () => pendingSaves.get(key),
    change: (save) => {
      const outcome = (save ? savePosting : removeSavedPosting)(userId, postingId).then(
        (answer) => {
          const account = savedAccount(userId)
          if (answer.status === 'saved') {
            account?.changes.set(postingId, true)
            // A late answer for an account signed out since never replaces the current one's dot.
            if (currentUser.value?.id === userId) unseenSaveAccount.value = userId
          }
          if (answer.status === 'removed') account?.changes.set(postingId, false)
          return answer
        },
      )
      const pending = { save, outcome }
      pendingSaves.set(key, pending)
      void outcome.finally(() => {
        if (pendingSaves.get(key) === pending) pendingSaves.delete(key)
      })
      return pending
    },
  }
}

// Guests get one sign-in link for both saving and reporting.
function previewOptions(posting: Posting): PreviewOptions {
  const distance = approximateLocation(posting.position)
  const userId = currentUser.value?.id
  if (!userId) {
    const signIn = { name: 'sign-in', query: { redirect: '/' } }
    return {
      distance,
      signIn: { href: router.resolve(signIn).href, open: () => void router.push(signIn) },
    }
  }
  const own = ownPostings?.userId === userId && ownPostings.ids.has(posting.id)
  return {
    distance,
    save: saveControl(userId, posting.id),
    report: own
      ? undefined
      : trackReport(userId, (item, sendThanks) => sendReport(userId, posting.id, item, sendThanks)),
  }
}

function listingMarker(posting: Posting) {
  const marker = L.marker(posting.position, { icon: listingIcon(posting), keyboard: true })
  // A function, so the posting age and its items are current whenever the preview opens.
  marker.bindPopup(() => {
    const shown = currentPosting(posting)
    return postingPreview(shown, icon, previewOptions(shown))
  }, POPUP_OPTIONS)
  marker.on({
    // Leaflet creates the marker's element, with role="button" and tabindex, only once the marker
    // is on a map that has a view, so it doesn't exist before this event.
    add: () => {
      const button = marker.getElement()
      button?.setAttribute('aria-label', markerLabel(currentPosting(posting)))
      button?.setAttribute('aria-expanded', 'false')
    },
    mouseover: () => showHoverPreview(marker, currentPosting(posting)),
    mouseout: () => hoverPreview?.close(),
    // Leaflet opens popups with Enter only; buttons also activate with Space.
    keydown: ({ originalEvent }) => {
      if (originalEvent.key !== ' ') return
      originalEvent.preventDefault()
      marker.togglePopup()
    },
    popupopen: ({ popup }) => {
      hoverPreview?.close()
      reportNotice.value = ''
      const button = marker.getElement()
      button?.setAttribute('aria-expanded', 'true')
      const container = popup.getElement()
      if (!container) return
      container.setAttribute('role', 'dialog')
      container.setAttribute('aria-label', previewTitle(currentPosting(posting)))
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
      // the page. Leaflet fades the popup out, so it is still in the DOM here. Without an element
      // the marker has left the map, as when its posting's last item was reported.
      if (popup.getElement()?.contains(document.activeElement)) {
        ;(button ?? container.value)?.focus({ preventScroll: true })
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
  const shown = new Map(matching.map((posting) => [posting.id, posting]))
  for (const [id, marker] of markers) {
    const posting = shown.get(id)
    if (posting) {
      // The add handler labels new markers; shown ones may have lost an item since.
      if (listingMarkers.hasLayer(marker)) {
        marker.getElement()?.setAttribute('aria-label', markerLabel(posting))
      } else {
        listingMarkers.addLayer(marker)
      }
    } else if (listingMarkers.hasLayer(marker)) {
      // Removing a marker closes its popup, but not the hover preview the pointer may have left on it.
      hoverPreview?.close()
      listingMarkers.removeLayer(marker)
    }
  }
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
  reportNotice.value = ''
  unlistedItems.clear()
  if (!supabase) return

  const request = new AbortController()
  listingsRequest = request
  listings.value = { status: 'loading' }
  let postings: Posting[]
  try {
    postings = await fetchNearbyPostings(discoveryCenter, radius.value, request.signal)
  } catch {
    if (request === listingsRequest) listings.value = { status: 'failed' }
    return
  }
  // A newer area or radius, or unmounting, replaced this request.
  if (request !== listingsRequest || !listingMarkers) return
  listingsRequest = undefined
  postings = listedOnly(postings)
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
  const ring = circleRing(center, radius.value)
  outsideShade.setLatLngs([WORLD, ring])
  discoveryCircle.setLatLngs(ring)
  void showListings()
  fittingArea = true
  map.fitBounds(center.toBounds(radius.value * 2), { padding: FIT_PADDING })
}

function updateZoomLimits() {
  if (!map) return
  canZoomIn.value = map.getZoom() < map.getMaxZoom()
  canZoomOut.value = map.getZoom() > map.getMinZoom()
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

watch(radius, () => setDiscoveryArea(discoveryCenter))

watch(matchingPostings, showMatchingMarkers)

// An open preview offers saving and reporting as the account signed in when it opened.
watch(
  () => currentUser.value?.id,
  (userId) => {
    closePreview()
    reportNotice.value = ''
    void loadOwnPostings(userId)
    loadSavedIds(userId)
  },
  { immediate: true },
)

onMounted(() => {
  if (!container.value) return

  map = L.map(container.value, { zoomControl: false })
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
  map.on('zoomend', updateZoomLimits)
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
    <MapToolbar
      v-model:radius="radius"
      :posting-count="postingCount"
      :searching="!!normalizedSearch"
      :can-zoom-in="canZoomIn"
      :can-zoom-out="canZoomOut"
      @zoom-in="map?.zoomIn()"
      @zoom-out="map?.zoomOut()"
    />
    <div class="map-area">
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
        <div :class="{ 'map-notice': listingsMessage || searchFeedback || reportNotice }">
          <p class="listings-message" role="status">{{ listingsMessage }}</p>
          <p class="listings-message" role="status">{{ reportNotice }}</p>
          <p v-if="searchFeedback" class="listings-message">{{ searchFeedback }}</p>
          <button
            v-if="listings.status === 'failed'"
            class="button button-secondary notice-action"
            type="button"
            @click="retryListings"
          >
            Try again
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.discovery {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-container);
}

.map-area {
  position: relative;
  display: grid;
}

/* Contains Leaflet's pane and control z-indexes so the notice can sit above them. */
.discovery-map {
  --marker-size: 30px;

  isolation: isolate;
  font-family: inherit;
  background: var(--color-canvas);
}

/* Drawn over the map, whose tiles would cover its own outline. */
.map-area:has(> .discovery-map:focus-visible)::after {
  position: absolute;
  inset: 0;
  pointer-events: none;
  content: '';
  border: 3px solid var(--color-ink);
}

/* CSS overrides the SVG attributes Leaflet sets, so these layers can use the colour tokens. */
.discovery-map :deep(.discovery-shade) {
  fill: var(--color-muted);
  fill-opacity: 0.2;
}

.discovery-map :deep(.discovery-circle) {
  stroke: var(--color-ink);
  stroke-opacity: 0.55;
  stroke-width: 2;
  stroke-dasharray: 6 6;
}

/* Above overlapping markers; Leaflet sets z-index inline. */
.discovery-map :deep(.listing-icon:focus-visible),
.discovery-map :deep(.listing-icon[aria-expanded='true']) {
  z-index: 10000 !important;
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
  color: var(--color-accent);
  background: var(--color-black);
  border: 2px solid var(--color-surface);
  border-radius: 50%;
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
  transition:
    color var(--transition),
    background-color var(--transition),
    border-color var(--transition);
}

.discovery-map :deep(.listing-icon:hover .listing-marker),
.discovery-map :deep(.listing-icon[aria-expanded='true'] .listing-marker) {
  color: var(--color-black);
  background: var(--color-accent);
  border-color: var(--color-black);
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

/* The preview's own styles are in postingPreview.css. In a popup it scrolls on short screens;
   Leaflet keeps wheel and touch scrolling here from moving the map. */
.discovery-map :deep(.listing-preview) {
  max-height: min(26rem, 55dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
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
    border: 2px solid var(--color-black);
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

/* Below the toolbar, at the opposite end from the attribution (bottom-right). */
.map-notices {
  position: absolute;
  top: 0.625rem;
  right: 0.625rem;
  z-index: 1;
  display: grid;
  gap: 0.375rem;
  justify-items: end;
  max-width: min(24rem, calc(100% - 1.25rem));
}

.map-notice {
  margin: 0;
  padding: 0.375rem 0.625rem;
  font-size: 0.875rem;
  color: var(--color-ink);
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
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

/* Edge to edge on mobile, where the map needs the full width. */
@media (width < 48rem) {
  .discovery {
    border: 0;
    border-radius: 0;
  }
}
</style>
