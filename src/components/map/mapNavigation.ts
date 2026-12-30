import type * as L from 'leaflet'

// While a zoom animation runs, Leaflet ignores fitBounds and setView.
export function isZoomAnimating(map: L.Map) {
  return !!map.getPane('mapPane')?.classList.contains('leaflet-zoom-anim')
}

// Removing the map during a zoom animation makes its end throw. A resize fires moveend too,
// hence the recheck.
export function removeMap(map: L.Map) {
  if (isZoomAnimating(map)) map.once('moveend', () => removeMap(map))
  else map.remove()
}

// Not `movestart`, which resizing the map fires too.
export function onNavigation(map: L.Map, callback: (event: L.LeafletEvent) => void) {
  map.on('dragstart zoomstart boxzoomend', callback)
  map.on('keydown', (keydown) => {
    const event = keydown.originalEvent
    if (event.target !== map.getContainer()) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key.startsWith('Arrow')) callback(keydown)
  })
}
