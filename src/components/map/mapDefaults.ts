import * as L from 'leaflet'

// Development fallback (Mannheim city centre) for maps without a known location. It is never the
// user's location, and the maps that show it say so.
export const DEVELOPMENT_CENTER: L.LatLngLiteral = { lat: 49.4875, lng: 8.466 }

// Leaflet doesn't follow the system's reduced motion setting by itself.
export function motionOptions(): L.MapOptions {
  const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return { zoomAnimation: animate, fadeAnimation: animate, inertia: animate }
}

// OSM tile usage policy: single host without subdomains, max zoom 19, visible attribution.
// Shared by every map, so a different provider for a public demo is a change in one place.
export function addOsmTiles(map: L.Map) {
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  }).addTo(map)
}
