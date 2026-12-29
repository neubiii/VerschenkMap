import { accountClient } from '@/supabase'
import { photoUrl } from './listing'

export type CollectedItem = {
  id: string
  title: string
  description?: string
  photoUrl?: string
  // Missing when the giver stays anonymous.
  posterName?: string
  reportedAt: Date
}

// `total` also counts reports beyond the newest ones the API returns at once.
export type CollectedItems = { items: CollectedItem[]; total: number }

export type CollectedItemsState =
  | { status: 'loading' }
  | { status: 'failed' }
  | ({ status: 'loaded'; userId: string } & CollectedItems)

type CollectedItemRow = {
  item_id: string
  title: string
  description: string | null
  photo_path: string | null
  display_name: string | null
  reported_at: string
}

export async function fetchCollectedItems(
  userId: string,
  signal: AbortSignal,
): Promise<CollectedItems> {
  const { data, count, error } = await accountClient(userId)
    .rpc('my_collected_items', undefined, { count: 'exact' })
    .abortSignal(signal)
  if (error) throw error
  // Without generated database types the client returns `any`; this is the function's result table.
  const rows: CollectedItemRow[] = data
  const items = rows.map((row) => ({
    id: row.item_id,
    title: row.title,
    description: row.description ?? undefined,
    photoUrl: photoUrl(row.photo_path),
    posterName: row.display_name ?? undefined,
    reportedAt: new Date(row.reported_at),
  }))
  return { items, total: count ?? items.length }
}
