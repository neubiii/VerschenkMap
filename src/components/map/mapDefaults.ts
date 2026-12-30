import * as L from 'leaflet'

export const DEVELOPMENT_CENTER: L.LatLngLiteral = { lat: 49.4875, lng: 8.466 }

export function motionOptions(): L.MapOptions {
  const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return { zoomAnimation: animate, fadeAnimation: animate, inertia: animate }
}

// OSM's tile policy: a single host, at most zoom 19 and visible attribution.
export function addOsmTiles(map: L.Map) {
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  }).addTo(map)
}
