import { photoUrl } from '@/features/discovery/listing'
import { supabase } from '@/supabase'

// posting_items_status_check allows only 'available' until the taken workflow adds more.
export type ItemStatus = 'available'

export type OwnPostingItem = {
  id: string
  title: string
  description?: string
  photoUrl?: string
  status: ItemStatus
}

export type OwnPosting = {
  id: string
  pickupAddress?: string
  createdAt: Date
  groupPhotoUrl?: string
  items: OwnPostingItem[]
}

type OwnPostingRow = {
  id: string
  pickup_address: string | null
  group_photo_path: string | null
  created_at: string
  posting_items: {
    id: string
    title: string
    description: string | null
    photo_path: string | null
    status: ItemStatus
  }[]
}

function toOwnPosting(row: OwnPostingRow): OwnPosting {
  return {
    id: row.id,
    pickupAddress: row.pickup_address ?? undefined,
    createdAt: new Date(row.created_at),
    groupPhotoUrl: photoUrl(row.group_photo_path),
    items: row.posting_items.map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description ?? undefined,
      photoUrl: photoUrl(item.photo_path),
      status: item.status,
    })),
  }
}

// One request for all postings and their items, read directly from the tables: RLS lets an account
// read only its own rows. The owner filter repeats that, so the owner_id index is used and every
// row belongs to `userId`, the account the caller shows. Items keep the order they were posted in.
export async function fetchOwnPostings(userId: string, signal: AbortSignal) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase
    .from('postings')
    .select(
      'id, pickup_address, group_photo_path, created_at, posting_items (id, title, description, photo_path, status)',
    )
    .eq('owner_id', userId)
    .order('created_at', { ascending: false })
    .order('id')
    .order('sort_order', { referencedTable: 'posting_items' })
    .order('id', { referencedTable: 'posting_items' })
    .abortSignal(signal)
  if (error) throw error
  // Without generated database types the client can't check the selected columns' types.
  const rows: OwnPostingRow[] = data
  return rows.map(toOwnPosting)
}
