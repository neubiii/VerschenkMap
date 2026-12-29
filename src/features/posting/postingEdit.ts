import type { LatLngLiteral } from 'leaflet'
import { createProfile } from '@/features/auth/profile'
import { accountClient } from '@/supabase'
import type { EditablePosting } from './ownPostings'

export type EditedItem = {
  id: string
  title: string
  description: string
  photo?: string
  taken: boolean
}

// The editor's own copy of a published posting, separate from the draft of a new one.
export type PostingEdit = {
  items: EditedItem[]
  pickupLocation?: LatLngLiteral
  pickupAddress: string
  // See PickupLocationPicker: the stored address counts as the donor's own text.
  filledPickupAddress: string
  showIdentity: boolean
}

// The arguments of update_posting besides the posting's id: only what differs from the stored posting.
export type PostingChanges = {
  details: {
    pickup_address?: string | null
    show_display_name?: boolean
    latitude?: number
    longitude?: number
  }
  changed_items: { id: string; title: string; description: string | null }[]
}

export type SaveOutcome =
  | { status: 'saved' | 'unconfirmed' }
  // Nothing was saved. `outdated`: an item was taken or the posting withdrawn meanwhile.
  | { status: 'outdated' }
  | { status: 'failed'; message: string }

export function toEdit(posting: EditablePosting): PostingEdit {
  return {
    items: posting.items.map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description ?? '',
      photo: item.photoUrl,
      taken: item.status === 'taken',
    })),
    pickupLocation: { ...posting.pickupLocation },
    pickupAddress: posting.pickupAddress ?? '',
    filledPickupAddress: '',
    showIdentity: posting.showDisplayName,
  }
}

export function changesOf(posting: EditablePosting, edit: PostingEdit): PostingChanges | undefined {
  const details: PostingChanges['details'] = {}
  const address = edit.pickupAddress.trim()
  if (address !== (posting.pickupAddress ?? '')) details.pickup_address = address || null
  if (edit.showIdentity !== posting.showDisplayName) details.show_display_name = edit.showIdentity
  const { lat, lng } = edit.pickupLocation ?? posting.pickupLocation
  if (lat !== posting.pickupLocation.lat || lng !== posting.pickupLocation.lng) {
    details.latitude = lat
    details.longitude = lng
  }

  const changed_items = edit.items.flatMap((item) => {
    const stored = posting.items.find(({ id }) => id === item.id)
    const title = item.title.trim()
    const description = item.description.trim()
    if (!stored || item.taken) return []
    if (title === stored.title && description === (stored.description ?? '')) return []
    return [{ id: item.id, title, description: description || null }]
  })

  return Object.keys(details).length || changed_items.length
    ? { details, changed_items }
    : undefined
}

// Applies the changes to a newer read of the posting, so everything else shows what is stored now.
export function rebase(
  changes: PostingChanges,
  edit: PostingEdit,
  posting: EditablePosting,
): PostingEdit {
  const { details, changed_items } = changes
  const stored = toEdit(posting)
  return {
    items: stored.items.map((item) => {
      const changed = changed_items.find(({ id }) => id === item.id)
      if (!changed || item.taken) return item
      return { ...item, title: changed.title, description: changed.description ?? '' }
    }),
    pickupLocation: 'latitude' in details ? edit.pickupLocation : stored.pickupLocation,
    pickupAddress: 'pickup_address' in details ? edit.pickupAddress : stored.pickupAddress,
    filledPickupAddress: edit.filledPickupAddress,
    showIdentity: details.show_display_name ?? stored.showIdentity,
  }
}

// Text too long, a not-null or check constraint, an unreadable id, input the function refused.
const REJECTED_CODES = ['22001', '23502', '23514', '22P02', '22023']
// The function doesn't exist, or the account may not call it.
const UNAVAILABLE_CODES = ['PGRST202', '42883', '42501']
// No such posting or item any more, or an item was taken.
const OUTDATED_CODES = ['P0002', '55000']

// A first display name is created on its own before the posting, so it stays even if the posting
// then isn't saved.
export async function savePosting(
  userId: string,
  postingId: string,
  changes: PostingChanges,
  newDisplayName?: string,
): Promise<SaveOutcome> {
  if (newDisplayName !== undefined) {
    try {
      if (!(await createProfile(accountClient(userId), newDisplayName))) {
        return {
          status: 'failed',
          message:
            'Your account already has a display name, perhaps added in another tab. Check it, then save again.',
        }
      }
    } catch {
      return {
        status: 'failed',
        message: 'Your display name couldn’t be saved, so your posting wasn’t changed. Try again.',
      }
    }
  }

  try {
    const { data, error } = await accountClient(userId).rpc('update_posting', {
      posting_id: postingId,
      ...changes,
    })
    if (!error) return { status: data === postingId ? 'saved' : 'unconfirmed' }
    if (OUTDATED_CODES.includes(error.code)) return { status: 'outdated' }
    if (REJECTED_CODES.includes(error.code)) {
      return {
        status: 'failed',
        message: 'These changes weren’t accepted, so nothing was saved. Check them and try again.',
      }
    }
    if (UNAVAILABLE_CODES.includes(error.code)) {
      return { status: 'failed', message: 'Saving isn’t available right now. Nothing was saved.' }
    }
  } catch {
    // No answer, so the outcome is unknown.
  }
  return { status: 'unconfirmed' }
}
