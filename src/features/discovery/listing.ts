import type { LatLngLiteral } from 'leaflet'

// A known object. Each one is its own posting_items row, even when posted alongside others.
export type ListingItem = {
  id: string
  title: string
}


export type Posting = {
  id: string
  position: LatLngLiteral
  createdAt: Date
  posterName?: string
  items: [ListingItem, ...ListingItem[]]
}
