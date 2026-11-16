<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { DiscoveryRadius } from './discoveryRadius'

const props = defineProps<{
  radius: DiscoveryRadius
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
const status = ref<LocationStatus>('locating')
const message = computed(() => STATUS_MESSAGES[status.value])

// Spherical earth radius used by LatLng.distanceTo, so the clip and the distance checks agree.
const EARTH_RADIUS = 6_371_000
// The clip polygon joins these points on the circle with straight lines, so it stays just inside the
// circle (by under 0.4 m at 5 km) and never beyond it.
const BOUNDARY_POINTS = 256
// OSM tile usage policy maximum.
const MAX_ZOOM = 19
const VIEW_CORNERS: L.PointTuple[] = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
]

// Kept outside Vue reactivity: proxying Leaflet's internal objects breaks identity checks
// and adds overhead for no benefit.
let map: L.Map | undefined
let tiles: L.TileLayer | undefined
let resizeObserver: ResizeObserver | undefined
let discoveryCenter = L.latLng(DEVELOPMENT_CENTER)
let boundary: L.LatLng[] = []
// Tiles currently in the map, so their clip can follow a new location or radius.
const tileCoords = new Map<HTMLElement, L.Coords>()
// Set while keepViewInside pans, so the move events of its own pan are not handled again.
let correcting = false

function circlePoints(center: L.LatLng, radius: number) {
  const lat = (center.lat * Math.PI) / 180
  const lng = (center.lng * Math.PI) / 180
  const angle = radius / EARTH_RADIUS
  return Array.from({ length: BOUNDARY_POINTS }, (_, i) => {
    const bearing = (2 * Math.PI * i) / BOUNDARY_POINTS
    const pointLat = Math.asin(
      Math.sin(lat) * Math.cos(angle) + Math.cos(lat) * Math.sin(angle) * Math.cos(bearing),
    )
    const pointLng =
      lng +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angle) * Math.cos(lat),
        Math.cos(angle) - Math.sin(lat) * Math.sin(pointLat),
      )
    return L.latLng((pointLat * 180) / Math.PI, (pointLng * 180) / Math.PI)
  })
}

// Hides the part of a tile outside the discovery circle. The clip is in the tile's own pixels, so it
// moves and scales with the tile through drags, zoom animations and pinches.
function clipTile(tile: HTMLElement, coords: L.Coords) {
  const view = map
  if (!view || !tiles) return

  const size = tiles.getTileSize()
  const origin = coords.scaleBy(size)
  const corners = [origin, origin.add([size.x, 0]), origin.add([0, size.y]), origin.add(size)]
  const inside = corners.every(
    (corner) => discoveryCenter.distanceTo(view.unproject(corner, coords.z)) <= props.radius,
  )
  if (inside) {
    tile.style.clipPath = ''
    return
  }
  const points = boundary.map((point) => {
    const { x, y } = view.project(point, coords.z).subtract(origin)
    return `${x.toFixed(2)}px ${y.toFixed(2)}px`
  })
  tile.style.clipPath = `polygon(${points.join()})`
}

function setDiscoveryArea(center: L.LatLng) {
  discoveryCenter = center
  boundary = circlePoints(center, props.radius)
  tileCoords.forEach((coords, tile) => clipTile(tile, coords))
  showView(center, lowestFittingZoom(center, MAX_ZOOM))
}

// Whether the whole map view, centred on `center` at `zoom` and enlarged by `margin` pixels on each
// side, lies inside the clip polygon. Checking the corners is enough because the circle is convex.
function viewFits(center: L.LatLng, zoom: number, margin = 0) {
  const view = map
  if (!view) return false

  const half = view.getSize().divideBy(2).add([margin, margin])
  const point = view.project(center, zoom)
  const limit = props.radius * Math.cos(Math.PI / BOUNDARY_POINTS)
  return VIEW_CORNERS.every(([x, y]) => {
    const corner = view.unproject(point.add([x * half.x, y * half.y]), zoom)
    return discoveryCenter.distanceTo(corner) <= limit
  })
}

function lowestFittingZoom(center: L.LatLng, zoom: number) {
  while (zoom > 0 && viewFits(center, zoom - 1)) zoom--
  return zoom
}

// The point nearest `center` on its line to the discovery centre at which the view fits. The 1 px
// margin absorbs panBy's rounding to whole pixels.
function fittingCenter(center: L.LatLng, zoom: number) {
  const view = map
  if (!view || viewFits(center, zoom)) return center

  const from = view.project(discoveryCenter, zoom)
  const offset = view.project(center, zoom).subtract(from)
  let inside = 0
  let outside = 1
  for (let i = 0; i < 20; i++) {
    const t = (inside + outside) / 2
    if (viewFits(view.unproject(from.add(offset.multiplyBy(t)), zoom), zoom, 1)) inside = t
    else outside = t
  }
  return view.unproject(from.add(offset.multiplyBy(inside)), zoom)
}

// Pulls the view back inside the circle when a drag, fling or keyboard pan takes it outside. Leaflet
// fires 'move' in the same task that moved the map, so the browser never paints the overshoot.
function keepViewInside() {
  const view = map
  // A resize can briefly leave the map too large for its zoom; onResize handles that.
  if (!view || correcting || !viewFits(discoveryCenter, view.getZoom())) return

  const zoom = view.getZoom()
  const center = view.getCenter()
  const target = view.project(fittingCenter(center, zoom), zoom)
  let offset = target.subtract(view.project(center, zoom)).round()
  const size = view.getSize()
  correcting = true
  // panBy resets the whole view for offsets larger than the map, which would break an ongoing drag.
  while (offset.x || offset.y) {
    const step = L.point(
      Math.max(-size.x, Math.min(size.x, offset.x)),
      Math.max(-size.y, Math.min(size.y, offset.y)),
    )
    view.panBy(step, { animate: false, noMoveStart: true })
    offset = offset.subtract(step)
  }
  correcting = false
}

// Zooming is anchored on the view centre, so the view can zoom out only as far as it still fits around
// that centre. Further out needs a move towards the discovery centre first.
function limitZoomOut() {
  if (map) map.setMinZoom(lowestFittingZoom(map.getCenter(), map.getZoom()))
}

// Moves the view without animation. minZoom is lowered first because setView clamps to it; it then
// follows the new view on moveend.
function showView(center: L.LatLng, zoom: number) {
  if (!map) return
  map.setMinZoom(Math.min(zoom, map.getMinZoom()))
  map.setView(center, zoom, { animate: false })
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

// A larger map may no longer fit: zoom in only as far as needed and move the view straight towards
// the discovery centre until it fits again. Otherwise the current view is kept.
function onResize() {
  if (!map) return
  const zoom = Math.max(map.getZoom(), lowestFittingZoom(discoveryCenter, MAX_ZOOM))
  showView(fittingCenter(map.getCenter(), zoom), zoom)
}

watch(
  () => props.radius,
  () => setDiscoveryArea(discoveryCenter),
)

onMounted(() => {
  if (!container.value) return

  // Zoom anchored on the centre (see limitZoomOut), and a hard stop instead of a bounce when a pinch
  // reaches minZoom.
  map = L.map(container.value, {
    scrollWheelZoom: 'center',
    doubleClickZoom: 'center',
    touchZoom: 'center',
    bounceAtZoomLimits: false,
    trackResize: false,
  })
  map.on({ move: keepViewInside, moveend: limitZoomOut, resize: onResize })
  setDiscoveryArea(discoveryCenter)
  // Replaces Leaflet's window resize tracking, which waits for the next frame and so lets the browser
  // paint one unrestricted frame first. ResizeObserver runs after layout but before paint.
  resizeObserver = new ResizeObserver(() => map?.invalidateSize())
  resizeObserver.observe(container.value)

  // OSM tile usage policy: single host without subdomains, max zoom 19, visible attribution.
  // tileloadstart fires before the new tile is painted, so no unclipped frame is ever shown.
  tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: MAX_ZOOM,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  })
    .on('tileloadstart', ({ tile, coords }) => {
      tileCoords.set(tile, coords)
      clipTile(tile, coords)
    })
    .on('tileunload', ({ tile }) => tileCoords.delete(tile))
  // Added only after `tiles` is assigned: the first tiles are created synchronously by addTo.
  tiles.addTo(map)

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
  resizeObserver?.disconnect()
  map?.remove()
  map = undefined
  tiles = undefined
})
</script>

<template>
  <div class="discovery">
    <div ref="container" class="discovery-map" role="region" aria-label="Map"></div>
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
