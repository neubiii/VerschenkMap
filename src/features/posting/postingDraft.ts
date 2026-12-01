import type { LatLngLiteral } from 'leaflet'

// A draft lives only in the posting view's memory: nothing is uploaded, saved or shown on the map.

// 'group': one shared photo shows every item, and the items are still entered one by one (later,
// AI suggestions from the photo will fill in these same items). 'individual': each item may have
// its own photo.
export type PhotoApproach = 'group' | 'individual'

export const PHOTO_APPROACH_LABELS: Record<PhotoApproach, string> = {
  group: 'One photo of all items',
  individual: 'A photo per item',
}

export type DraftItem = {
  id: number
  title: string
  description: string
  // Used only in the individual approach, but kept while the group approach is active, so
  // switching back restores it.
  photo?: File
}

export const TITLE_MAX_LENGTH = 80
export const DESCRIPTION_MAX_LENGTH = 500

// Formats every current browser can preview. The file input's `accept` is only a hint to the
// picker, so chosen files are checked as well.
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

// A counter rather than crypto.randomUUID, which is missing on plain-HTTP origins such as a phone
// testing the dev server over the local network.
let lastItemId = 0

export function createDraftItem(): DraftItem {
  lastItemId += 1
  return { id: lastItemId, title: '', description: '' }
}

export function hasTitle(item: DraftItem) {
  return item.title.trim() !== ''
}

export function isAcceptedPhoto(file: File) {
  return PHOTO_TYPES.includes(file.type)
}

// Five decimals is about one metre, finer than a tap can place a point. Coordinates only: the app
// never claims a street address for them.
export function formatCoordinates({ lat, lng }: LatLngLiteral) {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`
}
