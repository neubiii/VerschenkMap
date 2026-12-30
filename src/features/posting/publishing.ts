import type { LatLngLiteral } from 'leaflet'
import type { PostgrestError } from '@supabase/supabase-js'
import { createProfile } from '@/features/auth/profile'
import { useAuthStore } from '@/features/auth/authStore'
import { accountClient } from '@/supabase'
import {
  isSignedIn,
  PhotoUploadError,
  removePhotos,
  uploadPhotos,
  type PhotoUploads,
} from './photoUploads'

const NOT_SIGNED_IN_AS_PUBLISHER =
  'You’re no longer signed in with the account you started publishing with.'

type PostingInput = {
  location: LatLngLiteral
  pickupAddress: string
  showDisplayName: boolean
  newDisplayName?: string
  groupPhoto?: File
  items: { title: string; description: string; photo?: File }[]
}

type CreatePostingArgs = {
  posting_id: string
  latitude: number
  longitude: number
  pickup_address: string
  show_display_name: boolean
  group_photo_path: string | null
  items: { title: string; description: string; photo_path: string | null }[]
}

// Sending exactly this call again is safe: the same posting id creates at most one posting.
type PendingAttempt = {
  userId: string
  args: CreatePostingArgs
}

export type PublishOutcome =
  | { status: 'published' }
  | { status: 'failed'; message: string }
  | { status: 'pending'; message: string; attempt: PendingAttempt }

export type PublishState =
  | { status: 'idle' }
  | { status: 'busy'; progress: string }
  | Exclude<PublishOutcome, { status: 'published' }>

class PublishError extends Error {}

// Reused only after definite failures. With an unknown outcome the posting may exist, so its
// photos are neither reused nor deleted.
let uploads: PhotoUploads | undefined

export function discardUploads() {
  if (!uploads) return
  const { userId, paths } = uploads
  uploads = undefined
  removePhotos(userId, [...paths.values()])
}

async function uploadDraftPhotos(
  userId: string,
  files: File[],
  onProgress: (message: string) => void,
) {
  if (uploads?.userId !== userId) uploads = { userId, paths: new Map() }
  const { paths } = uploads

  const unused = [...paths].filter(([file]) => !files.includes(file))
  for (const [file] of unused) paths.delete(file)
  removePhotos(
    userId,
    unused.map(([, path]) => path),
  )
  return uploadPhotos(uploads, files, onProgress)
}

async function saveDisplayName(userId: string, displayName: string) {
  let created: boolean
  try {
    created = await createProfile(accountClient(userId), displayName)
  } catch {
    throw new PublishError(
      isSignedIn(userId) ? 'Your display name couldn’t be saved.' : NOT_SIGNED_IN_AS_PUBLISHER,
    )
  }
  if (!created) {
    throw new PublishError(
      'Your account already has a display name, perhaps added in another tab. Check it, then publish again.',
    )
  }
}

// PGRST001 and classes 08 and 57P: the connection broke, possibly while committing.
function isConnectionError(error: PostgrestError) {
  const { code } = error
  return !code || code === 'PGRST001' || code.startsWith('08') || code.startsWith('57P')
}

// Only errors known to mean that this request created nothing.
function definiteFailureMessage(error: PostgrestError) {
  switch (error.code) {
    case '42501':
    case 'PGRST301':
    case 'PGRST302':
    case 'PGRST303':
      return 'Your sign-in has expired or ended. Sign in again.'
    case '22023':
      return error.message
    case '23503':
      return 'One of the photos is no longer among your uploads.'
    case '23505':
      return 'A photo is already used by another posting, possibly an earlier attempt of yours that was published after all.'
    case '23502':
    case '23514':
      return 'A title, description or address is empty or too long.'
    case 'PGRST202':
    case 'PGRST203':
      return 'The server’s publishing function doesn’t match this version of the app.'
  }
}

function unknownOutcomeMessage(error: PostgrestError) {
  return isConnectionError(error)
    ? 'The connection was interrupted before the server confirmed your posting.'
    : `The server answered with an unexpected error (${error.code}) instead of confirming your posting.`
}

function pending(attempt: PendingAttempt, message: string): PublishOutcome {
  uploads = undefined
  return {
    status: 'pending',
    message: isSignedIn(attempt.userId) ? message : NOT_SIGNED_IN_AS_PUBLISHER,
    attempt,
  }
}

async function send(attempt: PendingAttempt, isRetry: boolean): Promise<PublishOutcome> {
  let data: unknown
  let error: PostgrestError | null
  try {
    ;({ data, error } = await accountClient(attempt.userId).rpc('create_posting', attempt.args))
  } catch {
    return pending(attempt, 'Something unexpected happened while publishing.')
  }

  if (!error) {
    if (data !== attempt.args.posting_id) {
      return pending(attempt, 'The server’s answer didn’t confirm your posting.')
    }
    uploads = undefined
    return { status: 'published' }
  }

  const failure = definiteFailureMessage(error)
  if (!failure) return pending(attempt, unknownOutcomeMessage(error))
  // The earlier request may have committed, or may still reach the server.
  if (isRetry) return pending(attempt, `Trying again failed. ${failure}`)

  // After 23505 nothing is deleted: the photos may be another posting's.
  if (error.code === '23503') discardUploads()
  else if (error.code === '23505') uploads = undefined
  else return { status: 'failed', message: failure }
  return { status: 'failed', message: `${failure} Publishing again uploads your photos again.` }
}

export async function publishPosting(
  input: PostingInput,
  onProgress: (message: string) => void,
): Promise<PublishOutcome> {
  const userId = useAuthStore().currentUser?.id
  if (!userId) return { status: 'failed', message: 'Sign in to publish.' }

  let args: CreatePostingArgs
  try {
    if (input.newDisplayName !== undefined) {
      onProgress('Saving your display name…')
      await saveDisplayName(userId, input.newDisplayName)
    }
    const files = [input.groupPhoto, ...input.items.map((item) => item.photo)].filter(
      (file) => file !== undefined,
    )
    const paths = await uploadDraftPhotos(userId, files, onProgress)
    if (!isSignedIn(userId)) throw new PublishError(NOT_SIGNED_IN_AS_PUBLISHER)
    args = {
      posting_id: crypto.randomUUID(),
      latitude: input.location.lat,
      longitude: input.location.lng,
      pickup_address: input.pickupAddress,
      show_display_name: input.showDisplayName,
      group_photo_path: input.groupPhoto ? (paths.get(input.groupPhoto) ?? null) : null,
      items: input.items.map((item) => ({
        title: item.title,
        description: item.description,
        photo_path: item.photo ? (paths.get(item.photo) ?? null) : null,
      })),
    }
  } catch (error) {
    return {
      status: 'failed',
      message: !isSignedIn(userId)
        ? NOT_SIGNED_IN_AS_PUBLISHER
        : error instanceof PublishError || error instanceof PhotoUploadError
          ? error.message
          : 'Something unexpected went wrong before your posting was sent, so it wasn’t published.',
    }
  }

  onProgress('Publishing your posting…')
  return send({ userId, args }, false)
}

export function retryPublishing(attempt: PendingAttempt): Promise<PublishOutcome> {
  return send(attempt, true)
}
