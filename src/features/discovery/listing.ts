import type { LatLngLiteral } from 'leaflet'
import { PHOTO_BUCKET } from '@/features/posting/postingDraft'
import { supabase } from '@/supabase'
import type { DiscoveryRadius } from './discoveryRadius'

// A known object. Each one is its own posting_items row, even when posted alongside others.
export type ListingItem = {
  id: string
  title: string
  description?: string
  photoUrl?: string
}

export type Posting = {
  id: string
  position: LatLngLiteral
  pickupAddress?: string
  createdAt: Date
  // Only when the donor chose to show their name.
  posterName?: string
  groupPhotoUrl?: string
  items: [ListingItem, ...ListingItem[]]
}

// One row of nearby_postings, which returns only public fields.
export type NearbyPostingRow = {
  id: string
  latitude: number
  longitude: number
  pickup_address: string | null
  created_at: string
  display_name: string | null
  group_photo_path: string | null
  items: { id: string; title: string; description: string | null; photo_path: string | null }[]
}

export function photoUrl(path: string | null) {
  if (!path || !supabase) return undefined
  return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl
}

export function toPosting(row: NearbyPostingRow): Posting | undefined {
  const items = row.items.map((item) => ({
    id: item.id,
    title: item.title,
    description: item.description ?? undefined,
    photoUrl: photoUrl(item.photo_path),
  }))
  const [first, ...others] = items
  // nearby_postings leaves out postings without an available item.
  if (!first) return undefined
  return {
    id: row.id,
    position: { lat: row.latitude, lng: row.longitude },
    pickupAddress: row.pickup_address ?? undefined,
    createdAt: new Date(row.created_at),
    posterName: row.display_name ?? undefined,
    groupPhotoUrl: photoUrl(row.group_photo_path),
    items: [first, ...others],
  }
}

// The posting without the given items, or undefined when none is left.
export function withoutItems(posting: Posting, removed: Set<string>): Posting | undefined {
  const [first, ...others] = posting.items.filter((item) => !removed.has(item.id))
  return first ? { ...posting, items: [first, ...others] } : undefined
}

// The most postings nearby_postings returns.
export const NEARBY_LIMIT = 200

// `limited` when there may be more postings than returned.
export type NearbyPostings = { postings: Posting[]; limited: boolean }

// The database filters by distance from the exact pickup location, newest first.
export async function fetchNearbyPostings(
  center: LatLngLiteral,
  radius: DiscoveryRadius,
  signal: AbortSignal,
): Promise<NearbyPostings> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase
    .rpc('nearby_postings', { center_lat: center.lat, center_lng: center.lng, radius_m: radius })
    .abortSignal(signal)
  if (error) throw error
  // Without generated database types the client returns `any`; this is the function's result table.
  const rows: NearbyPostingRow[] = data
  const postings = rows.map(toPosting).filter((posting) => posting !== undefined)
  return { postings, limited: rows.length >= NEARBY_LIMIT }
}
