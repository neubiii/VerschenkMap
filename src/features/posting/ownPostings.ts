import { createProfile } from '@/features/auth/profile'
import { photoUrl } from '@/features/discovery/listing'
import { accountClient } from '@/supabase'
import { PHOTO_BUCKET } from './postingDraft'

// Every request here is sent as the account whose postings are shown, never as whoever is signed
// in meanwhile; RLS limits it to that account's rows.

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
  showDisplayName: boolean
  createdAt: Date
  groupPhotoUrl?: string
  // The Storage paths of the group and item photos, deleted after the posting is withdrawn.
  photoPaths: string[]
  items: OwnPostingItem[]
}

// The outcome of a change. Only an answer containing the changed row counts as saved. 'failed'
// means nothing was changed, so the input can be corrected and saved again. Anything else, an error
// or no row, leaves it unknown whether the change was made, so callers read the postings again.
export type SaveResult<T> =
  { status: 'saved'; value: T } | { status: 'failed'; message: string } | { status: 'unconfirmed' }

type OwnPostingRow = {
  id: string
  pickup_address: string | null
  show_display_name: boolean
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
    showDisplayName: row.show_display_name,
    createdAt: new Date(row.created_at),
    groupPhotoUrl: photoUrl(row.group_photo_path),
    photoPaths: [row.group_photo_path, ...row.posting_items.map((item) => item.photo_path)].filter(
      (path) => path !== null,
    ),
    items: row.posting_items.map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description ?? undefined,
      photoUrl: photoUrl(item.photo_path),
      status: item.status,
    })),
  }
}

// One request for all postings and their items, read directly from the tables. The owner filter
// repeats RLS, so the owner_id index is used. Items keep the order they were posted in.
export async function fetchOwnPostings(userId: string, signal: AbortSignal) {
  const { data, error } = await accountClient(userId)
    .from('postings')
    .select(
      'id, pickup_address, show_display_name, group_photo_path, created_at, posting_items (id, title, description, photo_path, status)',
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

// Empty text is stored as null, as create_posting does; the table checks reject blank strings.
function optionalText(text: string) {
  return text.trim() || null
}

// Text too long (22001), or a column's not-null or check constraint (23502, 23514): the database
// refused the values, so the statement changed nothing.
const REJECTED_VALUE_CODES = ['22001', '23502', '23514']

// The row a change returned, with its stored values, or 'rejected'. Without exactly one row in the
// answer it's unknown whether the change was made: the request may not have arrived, its answer may
// be lost, or the posting may have been withdrawn meanwhile.
async function changedRow<T>(
  request: PromiseLike<{ data: T[] | null; error: { code: string } | null }>,
): Promise<T | 'rejected' | undefined> {
  try {
    const { data, error } = await request
    if (error && REJECTED_VALUE_CODES.includes(error.code)) return 'rejected'
    if (error || data?.length !== 1) return undefined
    return data[0]
  } catch {
    return undefined
  }
}

export async function saveItem(
  userId: string,
  itemId: string,
  changes: { title: string; description: string },
): Promise<SaveResult<Pick<OwnPostingItem, 'title' | 'description'>>> {
  const row = await changedRow<{ title: string; description: string | null }>(
    accountClient(userId)
      .from('posting_items')
      .update({ title: changes.title.trim(), description: optionalText(changes.description) })
      .eq('id', itemId)
      .select('title, description'),
  )
  if (row === 'rejected') {
    return { status: 'failed', message: 'The title or description is empty or too long.' }
  }
  if (!row) return { status: 'unconfirmed' }
  return { status: 'saved', value: { title: row.title, description: row.description ?? undefined } }
}

// Showing the name needs a profile, so one is created first when `newDisplayName` is given. If
// saving the posting then fails, the profile stays: it belongs to the account, not the posting.
export async function savePostingDetails(
  userId: string,
  postingId: string,
  changes: { pickupAddress: string; showDisplayName: boolean; newDisplayName?: string },
): Promise<SaveResult<Pick<OwnPosting, 'pickupAddress' | 'showDisplayName'>>> {
  if (changes.newDisplayName !== undefined) {
    let created: boolean
    try {
      created = await createProfile(accountClient(userId), changes.newDisplayName)
    } catch {
      return { status: 'failed', message: 'Your display name couldn’t be saved.' }
    }
    if (!created) {
      return {
        status: 'failed',
        message:
          'Your account already has a display name, perhaps added in another tab. Check it, then save again.',
      }
    }
  }

  const row = await changedRow<{ pickup_address: string | null; show_display_name: boolean }>(
    accountClient(userId)
      .from('postings')
      .update({
        pickup_address: optionalText(changes.pickupAddress),
        show_display_name: changes.showDisplayName,
      })
      .eq('id', postingId)
      .select('pickup_address, show_display_name'),
  )
  if (row === 'rejected') return { status: 'failed', message: 'The pickup address is too long.' }
  if (!row) return { status: 'unconfirmed' }
  return {
    status: 'saved',
    value: {
      pickupAddress: row.pickup_address ?? undefined,
      showDisplayName: row.show_display_name,
    },
  }
}

export type WithdrawResult =
  { status: 'withdrawn'; photosRemoved: boolean } | { status: 'unconfirmed' }

// Deleting the posting also deletes its items and photo references, which until then keep its
// photos from being deleted. So photos are deleted only once the posting's deletion is confirmed;
// when it isn't, they are kept, since the posting may still exist and show them.
export async function withdrawPosting(
  userId: string,
  posting: OwnPosting,
): Promise<WithdrawResult> {
  const deleted = await changedRow<{ id: string }>(
    accountClient(userId).from('postings').delete().eq('id', posting.id).select('id'),
  )
  if (!deleted || deleted === 'rejected') return { status: 'unconfirmed' }
  if (!posting.photoPaths.length) return { status: 'withdrawn', photosRemoved: true }

  try {
    const { data, error } = await accountClient(userId)
      .storage.from(PHOTO_BUCKET)
      .remove(posting.photoPaths)
    return {
      status: 'withdrawn',
      photosRemoved: !error && data.length === posting.photoPaths.length,
    }
  } catch {
    return { status: 'withdrawn', photosRemoved: false }
  }
}
