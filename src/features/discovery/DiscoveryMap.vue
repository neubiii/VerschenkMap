<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onWatcherCleanup,
  ref,
  shallowReactive,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { storeToRefs } from 'pinia'
import { PackageIcon, RotateCwIcon } from '@lucide/vue'
import { answeredChanges, trackChange } from '@/accountChanges'
import { DEVELOPMENT_CENTER } from '@/components/map/mapDefaults'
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
import {
  fetchNearbyPostings,
  NEARBY_LIMIT,
  withoutItems,
  type ListingItem,
  type NearbyPostings,
  type Posting,
} from './listing'
import MapToolbar from './MapToolbar.vue'
import PostingCard from './PostingCard.vue'
import PostingDetails from './PostingDetails.vue'
import PostingDialog from './PostingDialog.vue'
import { postingTitle } from './postingText'
import SavePosting from './SavePosting.vue'
import {
  isPostingSaved,
  removeSavedPosting,
  savePosting,
  type SaveChange,
  type SaveOutcome,
  type SaveState,
} from './savedPostings'
import { unseenSaveAccount } from './unseenSave'
import { metersBetween, useDiscoveryLeaflet, type DiscoveryArea } from './useDiscoveryLeaflet'

const props = defineProps<{
  search: string
}>()

const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 10_000,
  maximumAge: 5 * 60_000,
}

type LocationStatus =
  'locating' | 'located' | 'moved' | 'unsupported' | 'denied' | 'unavailable' | 'timeout'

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
  { status: 'unconfigured' | 'loading' | 'failed' } | ({ status: 'loaded' } & NearbyPostings)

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
const center = shallowRef(DEVELOPMENT_CENTER)
const area = computed<DiscoveryArea>(() => ({ center: center.value, radius: radius.value }))
const status = ref<LocationStatus>('locating')
const message = computed(() => STATUS_MESSAGES[status.value])
const listings = shallowRef<ListingsState>({ status: supabase ? 'loading' : 'unconfigured' })
const reportNotice = ref('')
const normalizedSearch = computed(() => props.search.trim().toLowerCase())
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
const postingCount = computed(() =>
  listings.value.status === 'loaded' ? matchingPostings.value.length : undefined,
)
const listingsMessage = computed(() => {
  const state = listings.value
  if (state.status !== 'loaded') return LISTINGS_MESSAGES[state.status]
  if (state.postings.length === 0) return 'No free items in this area right now.'
  return state.limited ? `Showing the newest ${NEARBY_LIMIT} postings here. There may be more.` : ''
})
const searchFeedback = computed(() => {
  const state = listings.value
  if (state.status !== 'loaded' || !state.postings.length || !normalizedSearch.value) return ''
  if (matchingPostings.value.length > 0) return ''
  return `No postings match your search “${props.search.trim()}”.`
})

let listingsRequest: AbortController | undefined
let listingsReadAt = 0
const trackReport = reportTracker()
const ownPostings = shallowRef<{ userId: string; ids: Set<string> }>()
// Read on every opening, so an older answer never passes as current.
const savedState = ref<SaveState>('loading')
const pendingSaves = shallowReactive(new Map<string, SaveChange>())

function approximateLocation(position: Posting['position']) {
  const meters = metersBetween(center.value, position)
  const from = status.value === 'located' ? 'from you' : "from the search area's centre"
  if (meters < 100) return `Less than 100 m ${from}`
  const distance =
    meters < 950 ? `${Math.round(meters / 100) * 100} m` : `${(meters / 1000).toFixed(1)} km`
  return `About ${distance} ${from}`
}

const selected = shallowRef<{ id: string; userId?: string }>()
const selectedPosting = computed(() => {
  const selection = selected.value
  if (!selection || selection.userId !== currentUser.value?.id) return undefined
  const state = listings.value
  if (state.status !== 'loaded') return undefined
  return state.postings.find(({ id }) => id === selection.id)
})

const { canZoomIn, canZoomOut, zoomIn, zoomOut, hoverContent, hoveredPosting, focusPosting } =
  useDiscoveryLeaflet({
    container,
    markerIcon,
    area,
    postings: matchingPostings,
    selectedId: computed(() => selectedPosting.value?.id),
    onOpen: openDetails,
    onNavigate: stopLocating,
  })

function openDetails(id: string) {
  reportNotice.value = ''
  selected.value = { id, userId: currentUser.value?.id }
}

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
    listings.value = { ...state, postings }
  }
  await nextTick()
  if (selectedPosting.value?.id !== postingId && currentUser.value?.id === userId) {
    reportNotice.value = reportMessage(outcome, item, sendThanks)
  }
  return outcome
}

function readSignal() {
  const request = new AbortController()
  onWatcherCleanup(() => request.abort())
  return request.signal
}

async function loadOwnPostings(userId: string | undefined) {
  const signal = readSignal()
  if (ownPostings.value?.userId !== userId) ownPostings.value = undefined
  if (!userId) return
  try {
    const ids = await fetchOwnPostingIds(userId, signal)
    if (!signal.aborted) ownPostings.value = { userId, ids }
  } catch {}
}

function saveKey(userId: string, postingId: string) {
  return `${userId}/${postingId}`
}

async function checkSaved(userId: string, postingId: string) {
  const signal = readSignal()
  try {
    const saved = await isPostingSaved(userId, postingId, signal)
    if (!signal.aborted) savedState.value = saved ? 'saved' : 'unsaved'
  } catch {
    if (!signal.aborted && savedState.value === 'loading') savedState.value = 'unknown'
  }
}

async function sendSaveChange(
  userId: string,
  postingId: string,
  save: boolean,
): Promise<SaveOutcome> {
  const change = (save ? savePosting : removeSavedPosting)(userId, postingId)
  const outcome = await trackChange(userId, 'saved', change)
  if (outcome.status === 'saved' && currentUser.value?.id === userId) {
    unseenSaveAccount.value = userId
  }
  const isOpen = selected.value?.userId === userId && selectedPosting.value?.id === postingId
  if (isOpen && outcome.status === 'saved') savedState.value = 'saved'
  if (isOpen && outcome.status === 'removed') savedState.value = 'unsaved'
  return outcome
}

function changeSaved(userId: string, postingId: string, save: boolean) {
  const key = saveKey(userId, postingId)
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

const answeredListingChanges = () => answeredChanges(currentUser.value?.id, 'reports', 'postings')

async function readListings() {
  listingsRequest?.abort()
  const request = new AbortController()
  listingsRequest = request
  listingsReadAt = answeredListingChanges()
  let nearby: NearbyPostings
  try {
    nearby = await fetchNearbyPostings(center.value, radius.value, request.signal)
  } catch {
    if (request === listingsRequest && listings.value.status === 'loading') {
      listings.value = { status: 'failed' }
    }
    return
  }
  if (request !== listingsRequest) return
  if (listingsReadAt !== answeredListingChanges()) return
  listingsRequest = undefined
  listings.value = { status: 'loaded', ...nearby }
}

function showListings() {
  reportNotice.value = ''
  if (!supabase) return
  listings.value = { status: 'loading' }
  void readListings()
}

function retryListings() {
  container.value?.focus({ preventScroll: true })
  showListings()
}

// A pending location can't be cancelled, and would undo the visitor's own navigation.
function stopLocating() {
  if (status.value === 'locating') status.value = 'moved'
}

function applyVisitorLocation({ coords }: GeolocationPosition) {
  if (status.value !== 'locating') return

  center.value = { lat: coords.latitude, lng: coords.longitude }
  status.value = 'located'
}

function showLocationError(error: GeolocationPositionError) {
  if (status.value !== 'locating') return

  if (error.code === error.PERMISSION_DENIED) status.value = 'denied'
  else if (error.code === error.TIMEOUT) status.value = 'timeout'
  else status.value = 'unavailable'
}

watch(area, showListings, { immediate: true })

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
  [
    () => selectedPosting.value?.id,
    () => selected.value?.userId,
    () => answeredChanges(currentUser.value?.id, 'saved'),
  ],
  ([postingId, userId], [previousId, previousUserId]) => {
    if (!postingId || !userId) return
    if (postingId !== previousId || userId !== previousUserId) savedState.value = 'loading'
    void checkSaved(userId, postingId)
  },
)

// Not while details are open: an unconfirmed report in them can still be sent again.
watch([answeredListingChanges, () => !!selectedPosting.value], ([count, open]) => {
  if (!open && listingsReadAt !== count) void readListings()
})

watch(
  selectedPosting,
  (posting, before) => {
    if (posting || !before) return
    selected.value = undefined
    focusPosting(before.id)
  },
  { flush: 'post' },
)

onMounted(() => {
  if (!('geolocation' in navigator)) {
    status.value = 'unsupported'
    return
  }
  navigator.geolocation.getCurrentPosition(
    applyVisitorLocation,
    showLocationError,
    GEOLOCATION_OPTIONS,
  )
})

onBeforeUnmount(() => {
  listingsRequest?.abort()
  listingsRequest = undefined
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
      @zoom-in="zoomIn"
      @zoom-out="zoomOut"
    />
    <div class="map-area">
      <div ref="container" class="discovery-map" role="region" aria-label="Map"></div>
      <span ref="markerIcon" hidden><PackageIcon :size="16" aria-hidden="true" /></span>

      <Teleport :to="hoverContent">
        <div v-if="hoveredPosting" class="hover-card">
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
              :state="savedState"
              :pending="pendingSaves.get(saveKey(details.userId, details.posting.id))"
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
        <!-- Always rendered, so screen readers announce changes. -->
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

.discovery-map {
  --marker-size: 30px;

  isolation: isolate;
  font-family: inherit;
  background: var(--color-canvas);
}

.map-area:has(> .discovery-map:focus-visible)::after {
  position: absolute;
  inset: 0;
  pointer-events: none;
  content: '';
  border: 2px solid var(--color-ink);
}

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

/* Leaflet sets z-index inline. */
.discovery-map :deep(.listing-icon:focus-visible),
.discovery-map :deep(.listing-active) {
  z-index: 10000 !important;
}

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
  width: min(19rem, calc(100vw - 1rem));
}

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

.listings-message {
  margin: 0;
  overflow-wrap: anywhere;
}

.notice-action {
  margin-top: 0.375rem;
}

@media (width < 48rem) {
  .discovery {
    border: 0;
    border-radius: 0;
  }
}
</style>
