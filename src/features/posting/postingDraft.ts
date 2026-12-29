import type { LatLngLiteral } from 'leaflet'

// The steps of posting and of editing a posting.
export const DRAFT_STEPS = ['choose', 'edit', 'location', 'review'] as const
export type DraftStep = (typeof DRAFT_STEPS)[number]
export type PostingStep = DraftStep | 'published'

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

// create_posting accepts 1 to 10 items.
export const MAX_ITEMS = 10
export const TITLE_MAX_LENGTH = 80
export const DESCRIPTION_MAX_LENGTH = 500

// The public Storage bucket for group and item photos, declared in supabase/config.jsonc.
export const PHOTO_BUCKET = 'posting-images'

// Must match allowed_mime_types and file_size_limit (5 MiB) of the posting-images bucket in
// supabase/config.jsonc, which Storage enforces.
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024

let lastItemId = 0

export function createDraftItem(): DraftItem {
  lastItemId += 1
  return { id: lastItemId, title: '', description: '' }
}

export function hasTitle(item: { title: string }) {
  return item.title.trim() !== ''
}

export function isAcceptedPhoto(file: File) {
  return PHOTO_TYPES.includes(file.type)
}

export const ADDRESS_MAX_LENGTH = 200

const COORDINATE_DECIMALS = 5

function formatDegrees(value: number) {
  return value.toFixed(COORDINATE_DECIMALS)
}

export function roundLocation({ lat, lng }: LatLngLiteral): LatLngLiteral {
  return { lat: Number(formatDegrees(lat)), lng: Number(formatDegrees(lng)) }
}

export function formatCoordinates({ lat, lng }: LatLngLiteral) {
  return `${formatDegrees(lat)}, ${formatDegrees(lng)}`
}
