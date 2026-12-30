import type { LatLngLiteral } from 'leaflet'
import { createProfile } from '@/features/auth/profile'
import { photoUrl } from '@/features/discovery/listing'
import { accountClient } from '@/supabase'
import type { EditablePosting } from './ownPostings'
import { PhotoUploadError, removePhotos, uploadPhotos, type PhotoUploads } from './photoUploads'

export type EditedItem = {
  id: string
  title: string
  description: string
  photo?: string
  newPhoto?: File
  taken: boolean
}

export type PostingEdit = {
  items: EditedItem[]
  newGroupPhoto?: File
  pickupLocation?: LatLngLiteral
  pickupAddress: string
  filledPickupAddress: string
  showIdentity: boolean
}

type PostingChanges = {
  details: {
    pickup_address?: string | null
    show_display_name?: boolean
    latitude?: number
    longitude?: number
  }
  groupPhoto?: File
  changed_items: { id: string; title: string; description: string | null; photo?: File }[]
}

export type EditedPhotos = PhotoUploads & { stored: string[]; uncertain: boolean }

export type SaveOutcome =
  | { status: 'saved' | 'unconfirmed' }
  | { status: 'outdated' | 'cancelled' }
  | { status: 'failed'; message: string }

export function toEditedPhotos(userId: string, { photoPaths }: EditablePosting): EditedPhotos {
  return { userId, paths: new Map(), stored: photoPaths, uncertain: false }
}

export function deleteSuperseded(photos: EditedPhotos, used: string[]) {
  removePhotos(
    photos.userId,
    photos.stored.filter((path) => !used.includes(path)),
  )
  photos.stored = used
}

export function finishPhotos(photos: EditedPhotos, used: string[]) {
  photos.stored = [...photos.stored, ...photos.paths.values()]
  photos.paths.clear()
  deleteSuperseded(photos, used)
}

export function discardPhotos({ userId, paths, uncertain }: EditedPhotos) {
  if (!uncertain) removePhotos(userId, [...paths.values()])
  paths.clear()
}

export function canReplaceGroupPhoto(posting: EditablePosting) {
  return !!posting.groupPhotoUrl && posting.items.every((item) => item.status !== 'taken')
}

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
    const photo = item.newPhoto
    if (!photo && title === stored.title && description === (stored.description ?? '')) return []
    return [{ id: item.id, title, description: description || null, photo }]
  })

  const groupPhoto = edit.newGroupPhoto
  return Object.keys(details).length || changed_items.length || groupPhoto
    ? { details, changed_items, groupPhoto }
    : undefined
}

export function rebase(
  changes: PostingChanges,
  edit: PostingEdit,
  posting: EditablePosting,
  { paths }: EditedPhotos,
): PostingEdit {
  const { details, changed_items, groupPhoto } = changes
  const stored = toEdit(posting)
  const unlessStored = (photo: File | undefined, storedUrl: string | undefined) =>
    photo && photoUrl(paths.get(photo) ?? null) === storedUrl ? undefined : photo
  return {
    items: stored.items.map((item) => {
      const changed = changed_items.find(({ id }) => id === item.id)
      if (!changed || item.taken) return item
      return {
        ...item,
        title: changed.title,
        description: changed.description ?? '',
        newPhoto: unlessStored(changed.photo, item.photo),
      }
    }),
    newGroupPhoto: canReplaceGroupPhoto(posting)
      ? unlessStored(groupPhoto, posting.groupPhotoUrl)
      : undefined,
    pickupLocation: 'latitude' in details ? edit.pickupLocation : stored.pickupLocation,
    pickupAddress: 'pickup_address' in details ? edit.pickupAddress : stored.pickupAddress,
    filledPickupAddress: edit.filledPickupAddress,
    showIdentity: details.show_display_name ?? stored.showIdentity,
  }
}

const REJECTED_CODES = ['22001', '23502', '23514', '22P02', '22023']
const PHOTO_CODES = ['23503', '23505']
const UNAVAILABLE_CODES = ['PGRST202', '42883', '42501']
const OUTDATED_CODES = ['P0002', '55000']

type SaveRequest = {
  posting: EditablePosting
  changes: PostingChanges
  photos: EditedPhotos
  newDisplayName?: string
  signal: AbortSignal
  onProgress: (message: string) => void
}

function pathsAfter(posting: EditablePosting, changes: PostingChanges, uploaded: string[]) {
  const replacedUrls = [
    changes.groupPhoto && posting.groupPhotoUrl,
    ...changes.changed_items.map(
      ({ id, photo }) => photo && posting.items.find((item) => item.id === id)?.photoUrl,
    ),
  ]
  const kept = posting.photoPaths.filter((path) => !replacedUrls.includes(photoUrl(path)))
  return [...kept, ...uploaded]
}

export async function savePosting(request: SaveRequest): Promise<SaveOutcome> {
  const { photos, signal } = request
  const outcome = await send(request)
  if (outcome.status === 'unconfirmed') photos.uncertain = true
  else if (outcome.status !== 'saved' && signal.aborted) discardPhotos(photos)
  return outcome
}

async function send({
  posting,
  changes: { details, changed_items, groupPhoto },
  photos,
  newDisplayName,
  signal,
  onProgress,
}: SaveRequest): Promise<SaveOutcome> {
  const { userId, paths } = photos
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

  const files = [groupPhoto, ...changed_items.map(({ photo }) => photo)].filter(
    (file) => file !== undefined,
  )
  if (files.length) {
    try {
      await uploadPhotos(photos, files, onProgress)
    } catch (error) {
      const reason =
        error instanceof PhotoUploadError ? error.message : 'A photo couldn’t be uploaded.'
      return { status: 'failed', message: `${reason} Nothing was saved.` }
    }
    if (signal.aborted) return { status: 'cancelled' }
    onProgress('Saving your changes…')
  }

  try {
    const { data, error } = await accountClient(userId).rpc('update_posting', {
      posting_id: posting.id,
      details: { ...details, group_photo_path: groupPhoto && paths.get(groupPhoto) },
      changed_items: changed_items.map(({ photo, ...item }) => ({
        ...item,
        photo_path: photo && paths.get(photo),
      })),
    })
    if (!error) {
      if (data !== posting.id) return { status: 'unconfirmed' }
      const uploaded = files.flatMap((file) => paths.get(file) ?? [])
      finishPhotos(photos, pathsAfter(posting, { details, changed_items, groupPhoto }, uploaded))
      return { status: 'saved' }
    }
    if (OUTDATED_CODES.includes(error.code)) return { status: 'outdated' }
    if (REJECTED_CODES.includes(error.code)) {
      return {
        status: 'failed',
        message: 'These changes weren’t accepted, so nothing was saved. Check them and try again.',
      }
    }
    if (PHOTO_CODES.includes(error.code)) {
      discardPhotos(photos)
      return {
        status: 'failed',
        message:
          'A new photo wasn’t accepted, so nothing was saved. Saving again uploads your photos again.',
      }
    }
    if (UNAVAILABLE_CODES.includes(error.code)) {
      return { status: 'failed', message: 'Saving isn’t available right now. Nothing was saved.' }
    }
  } catch {}
  return { status: 'unconfirmed' }
}
