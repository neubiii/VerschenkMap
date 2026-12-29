import type * as L from 'leaflet'

// Runs the action once no zoom animation is running. During one, Leaflet ignores fitBounds and
// setView, and removing the map makes the end of the animation throw.
export function afterZoomAnimation(map: L.Map, action: () => void) {
  if (map.getPane('mapPane')?.classList.contains('leaflet-zoom-anim')) {
    // Checked again, since a resize fires moveend too.
    map.once('moveend', () => afterZoomAnimation(map, action))
  } else {
    action()
  }
}

// Drags, zooms and arrow-key pans. Not `movestart`, which resizing the map fires too. Zooms the
// page starts itself are included, so callers disregard their own.
export function onNavigation(map: L.Map, callback: () => void) {
  // A box zoom that keeps the zoom level only pans.
  map.on('dragstart zoomstart boxzoomend', callback)
  map.on('keydown', ({ originalEvent: event }) => {
    // Leaflet pans only while the map itself has focus, and not with these modifiers.
    if (event.target !== map.getContainer()) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key.startsWith('Arrow')) callback()
  })
}
