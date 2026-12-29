import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { addOsmTiles, motionOptions } from '@/components/map/mapDefaults'
import { isZoomAnimating, onNavigation, removeMap } from '@/components/map/mapNavigation'
import type { Posting } from './listing'
import { daysSince, markerLabel } from './postingText'

export type DiscoveryArea = { center: L.LatLngLiteral; radius: number }

const FIT_PADDING: L.PointTuple = [24, 24]
const EARTH_RADIUS = 6_371_000
const RING_POINTS = 128
const HOVER_DELAY = 250
const CARD_MARGIN = 8
const WORLD: L.LatLngTuple[] = [
  [90, -180],
  [90, 180],
  [-90, 180],
  [-90, -180],
]

export function metersBetween(from: L.LatLngLiteral, to: L.LatLngLiteral) {
  return L.latLng(from).distanceTo(to)
}

function markerSizeAt(zoom: number) {
  if (zoom >= 18) return 42
  if (zoom >= 16) return 36
  return 30
}

function circleRing({ center, radius }: DiscoveryArea) {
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

export function useDiscoveryLeaflet({
  container,
  markerIcon,
  area,
  postings,
  selectedId,
  onOpen,
  onNavigate,
}: {
  container: Readonly<Ref<HTMLElement | null>>
  markerIcon: Readonly<Ref<HTMLElement | null>>
  area: Readonly<Ref<DiscoveryArea>>
  postings: Readonly<Ref<Posting[]>>
  selectedId: Readonly<Ref<string | undefined>>
  onOpen: (postingId: string) => void
  onNavigate: () => void
}) {
  const canZoomIn = ref(true)
  const canZoomOut = ref(true)
  const hoveredId = ref<string>()
  const hoveredPosting = computed(() => postings.value.find(({ id }) => id === hoveredId.value))
  const hoverContent = document.createElement('div')

  // Kept outside Vue reactivity: proxying Leaflet's internal objects breaks identity checks.
  let map: L.Map | undefined
  let outsideShade: L.Polygon | undefined
  let discoveryCircle: L.Polygon | undefined
  let hoverCard: L.Tooltip | undefined
  let resizeObserver: ResizeObserver | undefined
  let hoverTimer: number | undefined
  let canHover = false
  let markerSize = 0
  const markers = new Map<string, L.Marker>()
  // Marks a zoom as ours, not the visitor's. An animated fit starts zooming a frame later, so
  // it lasts until moveend.
  let fitting = false
  let fitWaiting = false

  function fitWhenIdle() {
    if (!map || !fitWaiting || fitting || isZoomAnimating(map)) return
    const { center, radius } = area.value
    fitWaiting = false
    fitting = true
    map.fitBounds(L.latLng(center).toBounds(radius * 2), { padding: FIT_PADDING })
  }

  function showArea() {
    if (!map) return
    const ring = circleRing(area.value)
    outsideShade?.setLatLngs([WORLD, ring])
    discoveryCircle?.setLatLngs(ring)
    fitWaiting = true
    fitWhenIdle()
  }

  function resizeMarkers(zoom: number) {
    const size = markerSizeAt(zoom)
    if (!map || size === markerSize) return
    markerSize = size
    map.getContainer().style.setProperty('--marker-size', `${size}px`)
  }

  function updateZoomLimits() {
    if (!map) return
    canZoomIn.value = map.getZoom() < map.getMaxZoom()
    canZoomOut.value = map.getZoom() > map.getMinZoom()
  }

  function closeHoverCard() {
    clearTimeout(hoverTimer)
    hoveredId.value = undefined
  }

  function showHoverCard(id: string) {
    clearTimeout(hoverTimer)
    if (markers.has(id)) hoveredId.value = id
    else closeHoverCard()
  }

  function markerEntered(id: string) {
    if (!canHover) return
    clearTimeout(hoverTimer)
    if (hoveredId.value === id) return
    if (hoveredId.value) hoverTimer = window.setTimeout(() => showHoverCard(id), HOVER_DELAY)
    else showHoverCard(id)
  }

  function keepHoverCard() {
    clearTimeout(hoverTimer)
  }

  function scheduleHoverClose() {
    clearTimeout(hoverTimer)
    hoverTimer = window.setTimeout(closeHoverCard, HOVER_DELAY)
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key === 'Escape') closeHoverCard()
  }

  function placeHoverCard() {
    if (!map || !hoverCard || !hoveredPosting.value) return
    const { x, y } = map.latLngToContainerPoint(hoveredPosting.value.position)
    const size = map.getSize()
    const halfWidth = hoverContent.offsetWidth / 2 + CARD_MARGIN
    const above = y - markerSize / 2 - CARD_MARGIN
    const fitsAbove = hoverContent.offsetHeight <= above || above >= size.y / 2
    const shift = Math.max(halfWidth, Math.min(x, size.x - halfWidth)) - x
    hoverCard.options.direction = fitsAbove ? 'top' : 'bottom'
    hoverCard.options.offset = [shift, fitsAbove ? -markerSize / 2 : markerSize / 2]
    hoverCard.update()
  }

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
      // Unset, so CSS sizes and centres the icon.
      iconSize: undefined,
    })
  }

  function listingMarker({ id, position }: Posting, icon: L.DivIcon) {
    return L.marker(position, { icon }).on({
      mouseover: () => markerEntered(id),
      mouseout: scheduleHoverClose,
      click: () => onOpen(id),
      keydown: ({ originalEvent }) => {
        if (originalEvent.key !== 'Enter' && originalEvent.key !== ' ') return
        originalEvent.preventDefault()
        onOpen(id)
      },
    })
  }

  function focusPosting(id: string) {
    const target = markers.get(id)?.getElement() ?? container.value
    target?.focus({ preventScroll: true })
  }

  function showPostings(shown: Posting[]) {
    if (!map) return
    const shownIds = new Set(shown.map(({ id }) => id))
    let focusLost = false
    for (const [id, marker] of markers) {
      if (shownIds.has(id)) continue
      if (marker.getElement() === document.activeElement) focusLost = true
      marker.remove()
      markers.delete(id)
    }
    for (const posting of shown) {
      let marker = markers.get(posting.id)
      if (marker) {
        marker.setLatLng(posting.position)
      } else {
        marker = listingMarker(posting, listingIcon(posting)).addTo(map)
        marker.getElement()?.setAttribute('aria-haspopup', 'dialog')
        markers.set(posting.id, marker)
      }
      marker.getElement()?.setAttribute('aria-label', markerLabel(posting))
    }
    if (focusLost) container.value?.focus({ preventScroll: true })
  }

  watch(area, showArea)
  watch(postings, showPostings)
  watch(selectedId, closeHoverCard)

  watch(hoveredPosting, (posting, before) => {
    if (!before || posting?.id === before.id) return
    if (hoverContent.contains(document.activeElement)) focusPosting(before.id)
  })

  watch(
    hoveredPosting,
    (posting) => {
      if (!map || !hoverCard) return
      if (!posting) {
        hoveredId.value = undefined
        hoverCard.close()
        return
      }
      hoverCard.setLatLng(posting.position).openOn(map)
      // It holds a button, so it isn't a tooltip to assistive tech.
      hoverCard.getElement()?.removeAttribute('role')
      placeHoverCard()
    },
    { flush: 'post' },
  )

  watch(
    () => selectedId.value ?? hoveredId.value,
    (active, before) => {
      if (before) markers.get(before)?.getElement()?.classList.remove('listing-active')
      if (active) markers.get(active)?.getElement()?.classList.add('listing-active')
    },
  )

  onMounted(() => {
    if (!container.value) return

    map = L.map(container.value, {
      ...motionOptions(),
      zoomControl: false,
      trackResize: false,
    })
    resizeObserver = new ResizeObserver(() => map?.invalidateSize({ debounceMoveend: true }))
    resizeObserver.observe(container.value)
    addOsmTiles(map)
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

    map.on('zoomanim', ({ zoom }) => resizeMarkers(zoom))
    map.on('zoom', ({ target }) => resizeMarkers(target.getZoom()))
    map.on('zoomend', updateZoomLimits)
    map.on('dragstart zoomstart', closeHoverCard)
    map.on('resize', placeHoverCard)
    map.on('moveend', () => {
      fitting = false
      fitWhenIdle()
    })
    onNavigation(map, ({ type }) => {
      if (fitting && type === 'zoomstart') return
      fitWaiting = false
      onNavigate()
    })

    hoverCard = L.tooltip({ interactive: true, opacity: 1, className: 'listing-tooltip' })
    hoverCard.setContent(hoverContent)
    hoverContent.addEventListener('mouseenter', keepHoverCard)
    hoverContent.addEventListener('mouseleave', scheduleHoverClose)
    L.DomEvent.disableClickPropagation(hoverContent)
    document.addEventListener('keydown', closeOnEscape)
    // Touch screens emulate hover on tap.
    canHover = window.matchMedia('(hover: hover)').matches

    showArea()
    showPostings(postings.value)
  })

  onBeforeUnmount(() => {
    clearTimeout(hoverTimer)
    document.removeEventListener('keydown', closeOnEscape)
    resizeObserver?.disconnect()
    // Cleared first: ending a pan, remove() fires moveend, which must not start a waiting fit.
    const removed = map
    map = undefined
    if (removed) removeMap(removed)
    markers.clear()
  })

  return {
    canZoomIn,
    canZoomOut,
    zoomIn: () => map?.zoomIn(),
    zoomOut: () => map?.zoomOut(),
    hoverContent,
    hoveredPosting,
    focusPosting,
  }
}
