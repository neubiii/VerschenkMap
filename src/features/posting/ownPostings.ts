import type { LatLngLiteral } from 'leaflet'
import { createProfile } from '@/features/auth/profile'
import { photoUrl } from '@/features/discovery/listing'
import { accountClient } from '@/supabase'
import { PHOTO_BUCKET } from './postingDraft'

export type ItemStatus = 'available' | 'taken'

export type CollectionReport = { id: string; sendThanks: boolean; reportedAt: Date }

export type OwnPostingItem = {
  id: string
  title: string
  description?: string
  photoUrl?: string
  status: ItemStatus
  // The active report, which hides an available item from Explore until it is dismissed. Marking
  // the item taken keeps it, with its thanks.
  report?: CollectionReport
}

// A taken item keeps its report, so "taken" wins.
export function displayStatus(item: OwnPostingItem) {
  if (item.status === 'taken') return 'taken'
  return item.report ? 'reported' : 'available'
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

// `userId` is the account the postings belong to; every change is sent as that account.
export type OwnPostingsState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'loaded'; userId: string; postings: OwnPosting[] }

export type SaveResult<T> =
  { status: 'saved'; value: T } | { status: 'failed'; message: string } | { status: 'unconfirmed' }

type ReportRow = {
  id: string
  send_thanks: boolean
  created_at: string
  dismissed_at: string | null
}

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
    collection_reports: ReportRow[]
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
      report: activeReport(item.collection_reports),
    })),
  }
}

// At most one per item; dismissed reports are kept, but no longer concern the owner.
function activeReport(reports: ReportRow[]) {
  const report = reports.find((candidate) => candidate.dismissed_at === null)
  if (!report) return undefined
  return { id: report.id, sendThanks: report.send_thanks, reportedAt: new Date(report.created_at) }
}

export async function fetchOwnPostings(userId: string, signal: AbortSignal) {
  const { data, error } = await accountClient(userId)
    .from('postings')
    .select(
      'id, pickup_address, show_display_name, group_photo_path, created_at, posting_items (id, title, description, photo_path, status, collection_reports (id, send_thanks, created_at, dismissed_at))',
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

// Text too long (22001), a column's not-null or check constraint (23502, 23514), or input a
// function refused (22023): the database refused the values, so the statement changed nothing.
const REJECTED_VALUE_CODES = ['22001', '23502', '23514', '22023']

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

// `location` is a chosen address suggestion's; without one, the pickup pin stays where it is.
export async function savePostingDetails(
  userId: string,
  postingId: string,
  changes: {
    pickupAddress: string
    showDisplayName: boolean
    location?: LatLngLiteral
    newDisplayName?: string
  },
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

  const row = await changedRow<{
    saved_pickup_address: string | null
    saved_show_display_name: boolean
  }>(
    accountClient(userId).rpc('update_posting_details', {
      posting_id: postingId,
      pickup_address: optionalText(changes.pickupAddress),
      show_display_name: changes.showDisplayName,
      latitude: changes.location?.lat ?? null,
      longitude: changes.location?.lng ?? null,
    }),
  )
  if (row === 'rejected') {
    return {
      status: 'failed',
      message:
        'These details weren’t accepted. Check the address and your name choice, then save again.',
    }
  }
  if (!row) return { status: 'unconfirmed' }
  return {
    status: 'saved',
    value: {
      pickupAddress: row.saved_pickup_address ?? undefined,
      showDisplayName: row.saved_show_display_name,
    },
  }
}

// Only mark_item_taken can change a status. It answers with the item's id once the item is taken
// by this call. Any other answer leaves the outcome unknown to the caller, including "already
// taken" (perhaps in another tab), so callers read the postings again.
export async function markItemTaken(userId: string, itemId: string) {
  try {
    const { data, error } = await accountClient(userId).rpc('mark_item_taken', { item_id: itemId })
    return !error && data === itemId
  } catch {
    return false
  }
}

// dismiss_collection_report answers whether the item is listed again. Only `true` is confirmed; any
// other answer, including "not listed" because the item was taken meanwhile, means the caller reads
// the postings again. A repeated dismissal is answered the same way.
export async function dismissCollectionReport(userId: string, reportId: string) {
  try {
    const { data, error } = await accountClient(userId).rpc('dismiss_collection_report', {
      report_id: reportId,
    })
    return !error && data === true
  } catch {
    return false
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
