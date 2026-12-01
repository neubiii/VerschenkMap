import type { LatLngLiteral } from 'leaflet'

// A known object. Each one is its own planned `listings` row, even when posted alongside others.
export type ListingItem = {
  id: string
  title: string
}

// What one poster published at one pickup location and time, drawn as a single marker: one or more
// separately identified items. `posterName` is present only when the poster chose to show their
// identity: like the planned `browseNearby` query, hidden posters' names never reach the browser.
export type Posting = {
  id: string
  position: LatLngLiteral
  createdAt: Date
  posterName?: string
  items: [ListingItem, ...ListingItem[]]
}
