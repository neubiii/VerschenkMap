import type { LatLngLiteral } from 'leaflet'
import { StorageApiError, type PostgrestError, type SupabaseClient } from '@supabase/supabase-js'
import { createProfile } from '@/features/auth/profile'
import { useAuthStore } from '@/features/auth/authStore'
import { createTokenClient, supabase } from '@/supabase'
import { PHOTO_BUCKET } from './postingDraft'

// The extensions the bucket's upload policy allows, for each type in PHOTO_TYPES.
const PHOTO_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

const NOT_SIGNED_IN_AS_PUBLISHER =
  'You’re no longer signed in with the account you started publishing with.'

export type PostingInput = {
  location: LatLngLiteral
  pickupAddress: string
  showDisplayName: boolean
  // Only when the name is shown and the account has no profile yet.
  newDisplayName?: string
  // Only the photos of the active photo approach.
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

// A create_posting call whose outcome isn't known. Sending exactly this call again is safe: with the
// same posting id, the database creates the posting at most once.
export type PendingAttempt = {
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

// A failure with a message for the user, before create_posting was called.
class PublishError extends Error {}

// Every publishing request goes through this client, bound to the account that started publishing,
// so another tab signing out or switching accounts can't make it run as someone else.
let account: { userId: string; client: SupabaseClient } | undefined

// Photos uploaded by attempts that failed, reused when publishing again so they aren't uploaded
// twice. Per account, since only the uploader can use or delete them. `reserved` holds the paths of
// attempts whose outcome isn't known, also after "Stop trying": such a call may still create its
// posting, so its photos are never deleted.
let uploads: { userId: string; paths: Map<File, string>; reserved: Set<string> } | undefined

function isSignedIn(userId: string) {
  return useAuthStore().currentUser?.id === userId
}

// The account's current access token, refreshed by the app's session when needed. Throws, so the
// request isn't sent, while no one or another account is signed in.
async function accessTokenOf(userId: string) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data } = await supabase.auth.getSession()
  if (data.session?.user.id !== userId)
    throw new Error('Not signed in with the publishing account.')
  return data.session.access_token
}

function clientFor(userId: string) {
  if (account?.userId !== userId) {
    account = { userId, client: createTokenClient(() => accessTokenOf(userId)) }
  }
  return account.client
}

// Best effort: a failure leaves an unused file behind, which costs only space. The database refuses
// to delete a photo that a posting uses.
function removePhotos(userId: string, paths: string[]) {
  if (!paths.length) return
  void clientFor(userId)
    .storage.from(PHOTO_BUCKET)
    .remove(paths)
    .catch(() => {})
}

// Deletes the uploads no unresolved attempt uses, and forgets them all, releasing their files.
export function discardUploads() {
  if (!uploads) return
  const { userId, paths, reserved } = uploads
  uploads = undefined
  removePhotos(
    userId,
    [...paths.values()].filter((path) => !reserved.has(path)),
  )
}

async function saveDisplayName(userId: string, displayName: string) {
  let created: boolean
  try {
    created = await createProfile(clientFor(userId), displayName)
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

function uploadErrorMessage(error: unknown, userId: string) {
  if (!isSignedIn(userId)) return NOT_SIGNED_IN_AS_PUBLISHER
  // Anything else is a request that got no answer.
  if (!(error instanceof StorageApiError)) {
    return 'A photo couldn’t be uploaded because the server couldn’t be reached. Check your connection.'
  }
  if (error.status === 401 || error.status === 403) {
    return 'The server didn’t accept your sign-in for uploading a photo. Sign in again.'
  }
  if (error.status === 413) return 'A photo is larger than the 5 MB limit.'
  return 'The server didn’t accept one of the photos.'
}

async function uploadPhotos(userId: string, files: File[], onProgress: (message: string) => void) {
  if (uploads?.userId !== userId) uploads = { userId, paths: new Map(), reserved: new Set() }
  const { paths, reserved } = uploads

  // Photos removed or replaced, or of the other photo approach, since an earlier attempt.
  const unused = [...paths].filter(([file]) => !files.includes(file))
  for (const [file] of unused) paths.delete(file)
  removePhotos(
    userId,
    unused.map(([, path]) => path).filter((path) => !reserved.has(path)),
  )

  // Random and unique, as the upload policy requires. Named before uploading, so the tasks below
  // fail only on their request.
  const pending = files
    .filter((file) => !paths.has(file))
    .map((file) => ({ file, path: `${crypto.randomUUID()}.${PHOTO_EXTENSIONS[file.type]}` }))
  let uploaded = 0
  const report = () => onProgress(`Uploading photos: ${uploaded} of ${pending.length} done…`)
  if (pending.length) report()

  const storage = clientFor(userId).storage.from(PHOTO_BUCKET)
  const results = await Promise.allSettled(
    pending.map(async ({ file, path }) => {
      // upsert stays off, so nothing is replaced.
      const { error } = await storage.upload(path, file, { contentType: file.type, upsert: false })
      if (error) {
        // In case the file was stored although the response was lost.
        removePhotos(userId, [path])
        throw error
      }
      paths.set(file, path)
      uploaded += 1
      report()
    }),
  )
  const failure = results.find((result) => result.status === 'rejected')
  if (failure) throw new PublishError(uploadErrorMessage(failure.reason, userId))
  return paths
}

// Without a code, no answer arrived, or the request wasn't sent at all. PGRST001 and classes 08 and
// 57P: the database connection broke, possibly while committing.
function isConnectionError(error: PostgrestError) {
  const { code } = error
  return !code || code === 'PGRST001' || code.startsWith('08') || code.startsWith('57P')
}

// Only for errors known to mean that this request created nothing: create_posting refused it, or
// PostgREST did before calling it. Any other error leaves the outcome unknown.
function definiteFailureMessage(error: PostgrestError) {
  switch (error.code) {
    case '42501':
    case 'PGRST301':
    case 'PGRST302':
    case 'PGRST303':
      return 'Your sign-in has expired or ended. Sign in again.'
    // create_posting's own messages for invalid input are written for people.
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

function photoPaths(args: CreatePostingArgs) {
  return [args.group_photo_path, ...args.items.map((item) => item.photo_path)].filter(
    (path) => path !== null,
  )
}

function pending(attempt: PendingAttempt, message: string): PublishOutcome {
  if (uploads?.userId === attempt.userId) {
    for (const path of photoPaths(attempt.args)) uploads.reserved.add(path)
  }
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
    ;({ data, error } = await clientFor(attempt.userId).rpc('create_posting', attempt.args))
  } catch {
    // The SDK reports failures in its result, so this is unexpected; the call may have gone out.
    return pending(attempt, 'Something unexpected happened while publishing.')
  }

  if (!error) {
    if (data !== attempt.args.posting_id) {
      return pending(attempt, 'The server’s answer didn’t confirm your posting.')
    }
    // Uploads the posting doesn't use were removed before it was created, so all that remain are
    // its photos, which can't be deleted now, and reserved ones, which must not be.
    uploads = undefined
    return { status: 'published' }
  }

  const failure = definiteFailureMessage(error)
  if (!failure) return pending(attempt, unknownOutcomeMessage(error))
  // A retry that failed doesn't show that the earlier request created nothing: that one may have
  // committed before, or may still reach the server.
  if (isRetry) return pending(attempt, `Trying again failed. ${failure}`)

  // A photo is missing, so the next try uploads them all again.
  if (error.code === '23503') discardUploads()
  return { status: 'failed', message: failure }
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
    const paths = await uploadPhotos(userId, files, onProgress)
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
      message:
        error instanceof PublishError
          ? error.message
          : 'Something unexpected went wrong before your posting was sent, so it wasn’t published.',
    }
  }

  onProgress('Publishing your posting…')
  return send({ userId, args }, false)
}

// Sends the attempt's call again unchanged, never the draft as it is now, and only as the account
// that started it.
export function retryPublishing(attempt: PendingAttempt): Promise<PublishOutcome> {
  return send(attempt, true)
}
