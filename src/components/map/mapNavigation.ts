import type * as L from 'leaflet'

// While a zoom animation runs, Leaflet ignores fitBounds and setView.
export function isZoomAnimating(map: L.Map) {
  return !!map.getPane('mapPane')?.classList.contains('leaflet-zoom-anim')
}

// Removing the map during a zoom animation makes the end of the animation throw.
export function removeMap(map: L.Map) {
  // Checked again, since a resize fires moveend too.
  if (isZoomAnimating(map)) map.once('moveend', () => removeMap(map))
  else map.remove()
}

// Drags, zooms and arrow-key pans. Not `movestart`, which resizing the map fires too. Zooms the
// page starts itself are included, so callers disregard their own.
export function onNavigation(map: L.Map, callback: (event: L.LeafletEvent) => void) {
  // A box zoom that keeps the zoom level only pans.
  map.on('dragstart zoomstart boxzoomend', callback)
  map.on('keydown', (keydown) => {
    const event = keydown.originalEvent
    // Leaflet pans only while the map itself has focus, and not with these modifiers.
    if (event.target !== map.getContainer()) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key.startsWith('Arrow')) callback(keydown)
  })
}
