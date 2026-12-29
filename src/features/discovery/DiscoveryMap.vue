<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowReactive,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { storeToRefs } from 'pinia'
import * as L from 'leaflet'
import { PackageIcon, RotateCwIcon } from '@lucide/vue'
import 'leaflet/dist/leaflet.css'
import { answeredChanges, trackChange } from '@/accountChanges'
import { addOsmTiles, DEVELOPMENT_CENTER } from '@/components/map/mapDefaults'
import { useAuthStore } from '@/features/auth/authStore'
import { supabase } from '@/supabase'
import {
  fetchOwnPostingIds,
  removesItem,
  reportCollection,
  reportMessage,
  reportTracker,
} from './collectionReport'
import { DEFAULT_DISCOVERY_RADIUS, type DiscoveryRadius } from './discoveryRadius'
import { fetchNearbyPostings, withoutItems, type ListingItem, type Posting } from './listing'
import MapToolbar from './MapToolbar.vue'
import PostingCard from './PostingCard.vue'
import PostingDetails from './PostingDetails.vue'
import PostingDialog from './PostingDialog.vue'
import { daysSince, markerLabel, postingTitle } from './postingText'
import SavePosting from './SavePosting.vue'
import {
  fetchSavedPostingIds,
  removeSavedPosting,
  savePosting,
  type SaveChange,
  type SaveOutcome,
  type SaveState,
} from './savedPostings'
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
const container = useTemplateRef<HTMLDivElement>('container')
const markerIcon = useTemplateRef<HTMLSpanElement>('markerIcon')
const radius = ref<DiscoveryRadius>(DEFAULT_DISCOVERY_RADIUS)
const canZoomIn = ref(true)
const canZoomOut = ref(true)
const status = ref<LocationStatus>('locating')
const message = computed(() => STATUS_MESSAGES[status.value])
const listings = shallowRef<ListingsState>({ status: supabase ? 'loading' : 'unconfigured' })
// The outcome of a report whose details had closed by the time it was answered.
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

// More than half a marker, so markers at the edge of the area stay fully visible.
const FIT_PADDING: L.PointTuple = [24, 24]
// Spherical earth radius used by Leaflet's distance calculations.
const EARTH_RADIUS = 6_371_000
const RING_POINTS = 128
// Time to move the pointer from a marker into its card, and to pass over other markers on the way.
const HOVER_DELAY = 250
const CARD_MARGIN = 8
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
// The hover card: Leaflet positions it and Vue renders the content into its element.
const hoverContent = document.createElement('div')
let hoverCard: L.Tooltip | undefined
let hoverTimer: number | undefined
let canHover = false
let discoveryCenter = L.latLng(DEVELOPMENT_CENTER)
let markerSize = 0
// The nearby_postings request in flight, aborted when a newer one starts or the map unmounts.
let listingsRequest: AbortController | undefined
// The account's changes answered when the latest read started; it may miss any answered since.
let listingsReadAt = 0
const trackReport = reportTracker()
// The signed-in account's postings, whose details offer no report. Until they load, or if they
// can't, the report is offered and report_collection refuses it.
const ownPostings = shallowRef<{ userId: string; ids: Set<string> }>()
// Numbers the reads, so only the latest one is used. The account alone can't tell, as it may have
// signed out and in again.
let ownPostingsRead = 0
let savedIdsRead = 0
// The signed-in account's saved postings. Changes confirmed since the last read win over `ids`.
type SavedIds = {
  userId: string
  status: 'loading' | 'unknown' | 'loaded'
  ids: Set<string>
  changes: Map<string, boolean>
}
const savedIds = shallowRef<SavedIds>()
// Saves and removals not answered yet, by account and posting, for details reopened meanwhile.
const pendingSaves = shallowReactive(new Map<string, SaveChange>())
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
}

// Built with DOM nodes, since Leaflet creates markers outside Vue's rendering.
function listingIcon(posting: Posting) {
  const days = daysSince(posting.createdAt)
  const age = document.createElement('span')
  age.className = 'listing-age'
  age.textContent = days === 0 ? 'Today' : `${days}d ago`
  const content = document.createElement('span')
  content.className = 'listing-marker'
  content.append(markerIcon.value?.firstElementChild?.cloneNode(true) ?? '', age)
  return L.divIcon({
    html: content,
    className: 'listing-icon',
    // Unset so CSS sizes and centres the icon; see resizeMarkers.
    iconSize: undefined,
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

const hoveredId = ref<string>()
const hoveredPosting = computed(() => currentPostings.value.get(hoveredId.value ?? ''))

// The posting whose details are open, as the account signed in when they were opened. Closes when
// the account changes or the posting leaves the results.
const selected = shallowRef<{ id: string; userId?: string }>()
const selectedPosting = computed(() => {
  const selection = selected.value
  if (!selection || selection.userId !== currentUser.value?.id) return undefined
  return currentPostings.value.get(selection.id)
})

function closeHoverCard() {
  clearTimeout(hoverTimer)
  hoveredId.value = undefined
  hoverCard?.close()
}

// Above the marker, or below it where there is more room, and always inside the map's sides.
function placeHoverCard(card: L.Tooltip, position: L.LatLngLiteral) {
  if (!map) return
  const { x, y } = map.latLngToContainerPoint(position)
  const size = map.getSize()
  const halfWidth = hoverContent.offsetWidth / 2 + CARD_MARGIN
  const above = y - markerSize / 2 - CARD_MARGIN
  const fitsAbove = hoverContent.offsetHeight <= above || above >= size.y / 2
  const shift = Math.max(halfWidth, Math.min(x, size.x - halfWidth)) - x
  card.options.direction = fitsAbove ? 'top' : 'bottom'
  card.options.offset = [shift, fitsAbove ? -markerSize / 2 : markerSize / 2]
  card.update()
}

async function showHoverCard(id: string) {
  clearTimeout(hoverTimer)
  hoveredId.value = id
  await nextTick()
  const posting = hoveredPosting.value
  if (!map || !hoverCard || !posting || posting.id !== id) return
  hoverCard.setLatLng(posting.position).openOn(map)
  // It holds a button, so it isn't a tooltip to assistive tech.
  hoverCard.getElement()?.removeAttribute('role')
  placeHoverCard(hoverCard, posting.position)
}

function markerEntered(id: string) {
  if (!canHover) return
  clearTimeout(hoverTimer)
  if (hoveredId.value === id) return
  if (hoveredId.value) hoverTimer = window.setTimeout(() => void showHoverCard(id), HOVER_DELAY)
  else void showHoverCard(id)
}

function scheduleHoverClose() {
  clearTimeout(hoverTimer)
  hoverTimer = window.setTimeout(closeHoverCard, HOVER_DELAY)
}

function keepHoverCard() {
  clearTimeout(hoverTimer)
}

function openDetails(id: string) {
  closeHoverCard()
  reportNotice.value = ''
  selected.value = { id, userId: currentUser.value?.id }
}

// A reported item leaves the results at once; the markers and the count follow from them.
async function sendReport(
  userId: string,
  postingId: string,
  item: ListingItem,
  sendThanks: boolean,
) {
  const outcome = await trackChange(
    userId,
    'reports',
    reportCollection(userId, item.id, sendThanks),
  )
  const state = listings.value
  if (removesItem(outcome) && state.status === 'loaded') {
    const reported = new Set([item.id])
    const postings = state.postings.flatMap((posting) => withoutItems(posting, reported) ?? [])
    listings.value = { status: 'loaded', postings }
  }
  await nextTick()
  // Open details show the outcome itself, and it is never shown to an account signed in since.
  if (selectedPosting.value?.id !== postingId && currentUser.value?.id === userId) {
    reportNotice.value = reportMessage(outcome, item, sendThanks)
  }
  return outcome
}

async function loadOwnPostings(userId: string | undefined) {
  const read = ++ownPostingsRead
  if (ownPostings.value?.userId !== userId) ownPostings.value = undefined
  if (!userId) return
  try {
    const ids = await fetchOwnPostingIds(userId)
    if (read === ownPostingsRead) ownPostings.value = { userId, ids }
  } catch {}
}

async function loadSavedIds(userId: string | undefined) {
  const read = ++savedIdsRead
  if (!userId) {
    savedIds.value = undefined
    return
  }
  const account: SavedIds =
    savedAccount(userId) ??
    shallowReactive({
      userId,
      status: 'loading',
      ids: new Set<string>(),
      changes: shallowReactive(new Map<string, boolean>()),
    })
  savedIds.value = account
  try {
    const ids = await fetchSavedPostingIds(userId)
    if (read !== savedIdsRead) return
    account.ids = ids
    account.status = 'loaded'
    account.changes.clear()
  } catch {
    if (read === savedIdsRead && account.status === 'loading') account.status = 'unknown'
  }
}

// Looked up each time: signing in again replaces the account's saved postings with a new read.
function savedAccount(userId: string) {
  return savedIds.value?.userId === userId ? savedIds.value : undefined
}

function saveState(userId: string, postingId: string): SaveState {
  const account = savedAccount(userId)
  if (!account) return 'loading'
  const changed = account.changes.get(postingId)
  if (changed === undefined && account.status !== 'loaded') return account.status
  return (changed ?? account.ids.has(postingId)) ? 'saved' : 'unsaved'
}

async function sendSaveChange(
  userId: string,
  postingId: string,
  save: boolean,
): Promise<SaveOutcome> {
  const change = (save ? savePosting : removeSavedPosting)(userId, postingId)
  let outcome = await trackChange(userId, 'saved', change)
  // Without a clear answer, it may have been stored all the same.
  if (outcome.status === 'failed' && savedAccount(userId)) {
    await loadSavedIds(userId)
    if (saveState(userId, postingId) === (save ? 'saved' : 'unsaved')) {
      outcome = { status: save ? 'saved' : 'removed' }
    }
  }
  const account = savedAccount(userId)
  if (outcome.status === 'saved') {
    account?.changes.set(postingId, true)
    // A late answer for an account signed out since never replaces the current one's dot.
    if (currentUser.value?.id === userId) unseenSaveAccount.value = userId
  }
  if (outcome.status === 'removed') account?.changes.set(postingId, false)
  return outcome
}

function changeSaved(userId: string, postingId: string, save: boolean) {
  const key = `${userId}/${postingId}`
  const outcome = sendSaveChange(userId, postingId, save)
  const pending = { save, outcome }
  pendingSaves.set(key, pending)
  void outcome.finally(() => {
    if (pendingSaves.get(key) === pending) pendingSaves.delete(key)
  })
}

const details = computed(() => {
  const posting = selectedPosting.value
  if (!posting) return undefined
  const userId = selected.value?.userId
  const own =
    !!userId && ownPostings.value?.userId === userId && ownPostings.value.ids.has(posting.id)
  return {
    posting,
    userId,
    own,
    distance: approximateLocation(posting.position),
    report:
      userId && !own
        ? trackReport(userId, (item, thanks) => sendReport(userId, posting.id, item, thanks))
        : undefined,
  }
})

function listingMarker(posting: Posting) {
  const marker = L.marker(posting.position, { icon: listingIcon(posting), keyboard: true })
  marker.on({
    // Leaflet creates the marker's element, with role="button" and tabindex, only once the marker
    // is on a map that has a view, so it doesn't exist before this event.
    add: () => {
      const button = marker.getElement()
      button?.setAttribute('aria-label', markerLabel(currentPosting(posting)))
      button?.setAttribute('aria-haspopup', 'dialog')
    },
    mouseover: () => markerEntered(posting.id),
    mouseout: scheduleHoverClose,
    click: () => openDetails(posting.id),
    // The marker is a div, so it doesn't activate from the keyboard by itself.
    keydown: ({ originalEvent }) => {
      if (originalEvent.key !== 'Enter' && originalEvent.key !== ' ') return
      originalEvent.preventDefault()
      openDetails(posting.id)
    },
  })
  return marker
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

// Markers that still match stay on the map, so their focus survives typing.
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
      if (hoveredId.value === id) closeHoverCard()
      listingMarkers.removeLayer(marker)
    }
  }
}

const answeredListingChanges = () => answeredChanges(currentUser.value?.id, 'reports', 'postings')

// Keeps the current results until the new ones arrive, and if they can't be read. Postings listed
// in both keep their marker, and so its focus.
async function readListings() {
  listingsRequest?.abort()
  const request = new AbortController()
  listingsRequest = request
  listingsReadAt = answeredListingChanges()
  let postings: Posting[]
  try {
    postings = await fetchNearbyPostings(discoveryCenter, radius.value, request.signal)
  } catch {
    if (request === listingsRequest && listings.value.status === 'loading') {
      listings.value = { status: 'failed' }
    }
    return
  }
  // A newer read or unmounting replaced this request, or a change answered since will.
  if (request !== listingsRequest || !listingMarkers) return
  if (listingsReadAt !== answeredListingChanges()) return
  listingsRequest = undefined
  const previous = markers
  markers = new Map(
    postings.map((posting) => [
      posting.id,
      previous.get(posting.id)?.setLatLng(posting.position) ?? listingMarker(posting),
    ]),
  )
  for (const [id, marker] of previous) {
    if (markers.has(id)) continue
    if (hoveredId.value === id) closeHoverCard()
    listingMarkers.removeLayer(marker)
  }
  listings.value = { status: 'loaded', postings }
}

// Markers of the previous area are removed at once, so the map and the count never show postings
// from a different area or radius than the one requested.
function showListings() {
  if (!listingMarkers) return
  closeHoverCard()
  listingMarkers.clearLayers()
  markers = new Map()
  reportNotice.value = ''
  if (!supabase) return
  listings.value = { status: 'loading' }
  void readListings()
}

// The button disappears while loading, so focus moves to the map, where the results appear.
function retryListings() {
  container.value?.focus({ preventScroll: true })
  showListings()
}

// Runs only for a new location or radius, never after the user pans or zooms, so manual
// exploration is not undone and panning or zooming never fetches postings.
function setDiscoveryArea(center: L.LatLng) {
  if (!map || !outsideShade || !discoveryCircle) return
  discoveryCenter = center
  const ring = circleRing(center, radius.value)
  outsideShade.setLatLngs([WORLD, ring])
  discoveryCircle.setLatLngs(ring)
  showListings()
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

watch(
  () => currentUser.value?.id,
  () => (reportNotice.value = ''),
)

watch(
  [() => currentUser.value?.id, () => answeredChanges(currentUser.value?.id, 'postings')],
  ([userId]) => loadOwnPostings(userId),
  { immediate: true },
)

watch(
  [() => currentUser.value?.id, () => answeredChanges(currentUser.value?.id, 'saved')],
  ([userId]) => loadSavedIds(userId),
  { immediate: true },
)

// Not while details are open: an unconfirmed report in them can still be sent again.
watch([answeredListingChanges, () => !!selectedPosting.value], ([count, open]) => {
  if (listingMarkers && !open && listingsReadAt !== count) void readListings()
})

// Focus returns to the marker, or to the map if the posting is gone from it.
watch(
  selectedPosting,
  (posting, before) => {
    if (posting || !before) return
    selected.value = undefined
    const target = markers.get(before.id)?.getElement() ?? container.value
    target?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)

watch(
  () => selectedPosting.value?.id ?? hoveredId.value,
  (active, before) => {
    if (before) markers.get(before)?.getElement()?.classList.remove('listing-active')
    if (active) markers.get(active)?.getElement()?.classList.add('listing-active')
  },
)

// Dismisses the hover card without moving the pointer, wherever the focus is.
function closeOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') closeHoverCard()
}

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
  // `zoomanim` covers animated zooms, `zoom` the rest.
  map.on('zoomanim', ({ zoom }) => resizeMarkers(zoom))
  map.on('zoom', ({ target }) => resizeMarkers(target.getZoom()))
  map.on('zoomend', updateZoomLimits)
  // Only drags, zooms and arrow-key pans count as the visitor's navigation. movestart isn't used,
  // because resizing the map fires it too.
  map.on('dragstart', stopLocating)
  map.on('dragstart zoomstart', closeHoverCard)
  map.on('zoomstart', () => {
    if (!fittingArea) stopLocating()
  })
  map.on('moveend', () => (fittingArea = false))
  map.on('keydown', ({ originalEvent }) => {
    if (originalEvent.key.startsWith('Arrow')) stopLocating()
  })
  hoverCard = L.tooltip({ interactive: true, opacity: 1, className: 'listing-tooltip' })
  hoverCard.setContent(hoverContent)
  // Clicks and presses on the card don't reach the map.
  L.DomEvent.disableClickPropagation(hoverContent)
  document.addEventListener('keydown', closeOnEscape)
  // Touch screens emulate hover on tap, which would flash the hover card before the details.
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
  clearTimeout(hoverTimer)
  document.removeEventListener('keydown', closeOnEscape)
  map?.remove()
  map = undefined
  outsideShade = undefined
  discoveryCircle = undefined
  listingMarkers = undefined
  markers = new Map()
  hoverCard = undefined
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
      <div ref="container" class="discovery-map" role="region" aria-label="Map"></div>
      <!-- Cloned into markers, which Leaflet creates outside Vue's rendering. -->
      <span ref="markerIcon" hidden><PackageIcon :size="16" aria-hidden="true" /></span>

      <Teleport :to="hoverContent">
        <div
          v-if="hoveredPosting"
          class="hover-card"
          @mouseenter="keepHoverCard"
          @mouseleave="scheduleHoverClose"
        >
          <PostingCard
            :posting="hoveredPosting"
            :place="approximateLocation(hoveredPosting.position)"
            @open="openDetails(hoveredPosting.id)"
          />
        </div>
      </Teleport>

      <PostingDialog
        v-if="details"
        :key="details.posting.id"
        :label="postingTitle(details.posting)"
        @close="selected = undefined"
      >
        <PostingDetails
          :posting="details.posting"
          :own="details.own"
          :distance="details.distance"
          :report="details.report"
          @close="selected = undefined"
        >
          <template #actions>
            <SavePosting
              v-if="details.userId"
              :state="saveState(details.userId, details.posting.id)"
              :pending="pendingSaves.get(`${details.userId}/${details.posting.id}`)"
              @change="changeSaved(details.userId, details.posting.id, $event)"
            />
            <RouterLink
              v-else
              class="button button-secondary"
              :to="{ name: 'sign-in', query: { redirect: '/' } }"
            >
              Sign in to save or report
            </RouterLink>
          </template>
        </PostingDetails>
      </PostingDialog>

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
            <RotateCwIcon :size="18" aria-hidden="true" />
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
  grid-template-columns: minmax(0, 1fr);
  overflow: hidden;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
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
  border: 2px solid var(--color-ink);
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
.discovery-map :deep(.listing-active) {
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
  color: var(--color-black);
  background: var(--color-accent);
  border: 1px solid var(--color-black);
  border-radius: 50%;
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
  transition:
    box-shadow var(--transition),
    transform var(--transition);
}

.discovery-map :deep(.listing-icon:hover .listing-marker),
.discovery-map :deep(.listing-active .listing-marker) {
  transform: scale(1.15);
}

.discovery-map :deep(.listing-active .listing-marker) {
  box-shadow:
    0 0 0 1.5px var(--color-black),
    0 2px 8px rgb(0 0 0 / 0.45);
}

.discovery-map :deep(.listing-icon:focus-visible) {
  outline: none;
}

.discovery-map :deep(.listing-icon:focus-visible .listing-marker) {
  outline: var(--focus-ring);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--color-surface);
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

/* Leaflet's tooltip only positions the card. */
.discovery-map :deep(.listing-tooltip) {
  padding: 0;
  white-space: normal;
  background: none;
  border: 0;
  border-radius: var(--radius-panel);
  box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 0.28);
}

.discovery-map :deep(.listing-tooltip::before) {
  display: none;
}

.hover-card {
  width: 19rem;
}

/* Plays when a marker appears (new results, or shown again by the search), not continuously. */
@media (prefers-reduced-motion: no-preference) {
  .discovery-map :deep(.listing-marker::after) {
    position: absolute;
    inset: -1px;
    content: '';
    border: 1px solid var(--color-black);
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

/* Bottom left, clear of the attribution and of cards, which open above their marker. */
.map-notices {
  position: absolute;
  bottom: 1.75rem;
  left: 0.625rem;
  z-index: 1;
  display: grid;
  gap: 0.375rem;
  justify-items: start;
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
