import type { LatLngLiteral } from 'leaflet'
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

// `total` also counts postings beyond the newest ones the API returns at once.
export type OwnPostings = { postings: OwnPosting[]; total: number }

// `userId` is the account the postings belong to; every change is sent as that account.
export type OwnPostingsState =
  | { status: 'loading' }
  | { status: 'failed' }
  | ({ status: 'loaded'; userId: string } & OwnPostings)

// With the exact pickup spot, which only the editor needs.
export type EditablePosting = OwnPosting & { pickupLocation: LatLngLiteral }

type ReportRow = {
  id: string
  send_thanks: boolean
  created_at: string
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

// At most one per item.
function activeReport([report]: ReportRow[]) {
  if (!report) return undefined
  return { id: report.id, sendThanks: report.send_thanks, reportedAt: new Date(report.created_at) }
}

// The API returns a geography point as hex: little-endian, SRID 4326, then longitude and latitude
// as doubles.
function toLocation(value: string): LatLngLiteral {
  const hex = /^0101000020E6100000([0-9A-F]{32})$/i.exec(value)?.[1]
  if (!hex) throw new Error('Unexpected pickup location format.')
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16))
  const view = new DataView(bytes.buffer)
  return { lat: view.getFloat64(8, true), lng: view.getFloat64(0, true) }
}

const COLUMNS =
  'id, pickup_address, show_display_name, group_photo_path, created_at, posting_items (id, title, description, photo_path, status, collection_reports (id, send_thanks, created_at))'

// Dismissed reports are kept, but no longer concern the owner. The filter leaves out only them,
// never their items.
function selectOwnPostings(userId: string, columns: string, signal: AbortSignal) {
  return accountClient(userId)
    .from('postings')
    .select(columns, { count: 'exact' })
    .eq('owner_id', userId)
    .is('posting_items.collection_reports.dismissed_at', null)
    .order('created_at', { ascending: false })
    .order('id')
    .order('sort_order', { referencedTable: 'posting_items' })
    .order('id', { referencedTable: 'posting_items' })
    .abortSignal(signal)
}

export async function fetchOwnPostings(userId: string, signal: AbortSignal): Promise<OwnPostings> {
  const { data, count, error } = await selectOwnPostings(userId, COLUMNS, signal).overrideTypes<
    OwnPostingRow[],
    { merge: false }
  >()
  if (error) throw error
  return { postings: data.map(toOwnPosting), total: count ?? data.length }
}

// Undefined when the account has no such posting, including an id that isn't a UUID (22P02).
export async function fetchOwnPosting(
  userId: string,
  postingId: string,
  signal: AbortSignal,
): Promise<EditablePosting | undefined> {
  const { data, error } = await selectOwnPostings(userId, `pickup_location, ${COLUMNS}`, signal)
    .eq('id', postingId)
    .overrideTypes<(OwnPostingRow & { pickup_location: string })[], { merge: false }>()
  if (error?.code === '22P02') return undefined
  if (error) throw error
  const [row] = data
  return row && { ...toOwnPosting(row), pickupLocation: toLocation(row.pickup_location) }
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

// Reads exactly this posting as its owner, who can always see it while it exists. Only a successful
// read that finds nothing shows that it is gone.
async function isGone(userId: string, postingId: string) {
  try {
    const { data, error } = await accountClient(userId)
      .from('postings')
      .select('id')
      .eq('id', postingId)
      .eq('owner_id', userId)
    return !error && data.length === 0
  } catch {
    return false
  }
}

// Deleting the posting also deletes its items and photo references, which until then keep its
// photos from being deleted. So photos are deleted only once the posting is known to be gone; when it
// isn't, they are kept, since the posting may still exist and show them.
export async function withdrawPosting(
  userId: string,
  posting: OwnPosting,
): Promise<WithdrawResult> {
  let deleted = false
  try {
    const { data, error } = await accountClient(userId)
      .from('postings')
      .delete()
      .eq('id', posting.id)
      .select('id')
    deleted = !error && data.length === 1
  } catch {
    // No answer, so the posting may be gone all the same.
  }
  if (!deleted && !(await isGone(userId, posting.id))) return { status: 'unconfirmed' }
  if (!posting.photoPaths.length) return { status: 'withdrawn', photosRemoved: true }

  try {
    const { data, error } = await accountClient(userId)
      .storage.from(PHOTO_BUCKET)
      .remove(posting.photoPaths)
    // The answer lists only photos deleted now. After a withdrawal found by the check, perhaps made
    // in another tab, missing ones were deleted before.
    const photosRemoved = !error && (!deleted || data.length === posting.photoPaths.length)
    return { status: 'withdrawn', photosRemoved }
  } catch {
    return { status: 'withdrawn', photosRemoved: false }
  }
}
