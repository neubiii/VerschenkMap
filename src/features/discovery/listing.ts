import type { LatLngLiteral } from 'leaflet'

// `kind` mirrors the planned `listings.kind` column. A surprise group's count is optional because a
// group can be posted without one.
export type Listing = {
  id: string
  title: string
  position: LatLngLiteral
  createdAt: Date
} & ({ kind: 'item' } | { kind: 'surprise_group'; count?: number })
