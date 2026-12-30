import { StorageApiError } from '@supabase/supabase-js'
import { useAuthStore } from '@/features/auth/authStore'
import { accountClient } from '@/supabase'
import { normalizePhoto } from './normalizePhoto'
import { PHOTO_BUCKET, PHOTO_MAX_BYTES } from './postingDraft'

const PHOTO_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

const ACCOUNT_CHANGED = 'You’re no longer signed in with the account you started with.'

export type PhotoUploads = { userId: string; paths: Map<File, string> }

export class PhotoUploadError extends Error {}

export function isSignedIn(userId: string) {
  return useAuthStore().currentUser?.id === userId
}

// Best effort. The database refuses to delete a photo that a posting uses.
export function removePhotos(userId: string, paths: string[]) {
  if (!paths.length) return
  void accountClient(userId)
    .storage.from(PHOTO_BUCKET)
    .remove(paths)
    .catch(() => {})
}

function uploadErrorMessage(error: unknown, userId: string) {
  if (!isSignedIn(userId)) return ACCOUNT_CHANGED
  if (!(error instanceof StorageApiError)) {
    return 'A photo couldn’t be uploaded because the server couldn’t be reached. Check your connection.'
  }
  if (error.status === 401 || error.status === 403) {
    return 'The server didn’t accept your sign-in for uploading a photo. Sign in again.'
  }
  if (error.status === 413) return 'A photo is larger than the 5 MB limit.'
  return 'The server didn’t accept one of the photos.'
}

async function preparePhoto(file: File, signal?: AbortSignal) {
  try {
    return await normalizePhoto(file, PHOTO_MAX_BYTES, signal)
  } catch {
    throw new PhotoUploadError(
      `The photo “${file.name}” couldn’t be prepared for uploading. Choose a different one, then try again.`,
    )
  }
}

export async function uploadPhotos(
  uploads: PhotoUploads,
  files: File[],
  onProgress: (message: string) => void,
  signal?: AbortSignal,
) {
  const { userId, paths } = uploads

  // One at a time, since a decoded photo takes far more memory than its file.
  const missing = files.filter((file) => !paths.has(file))
  const pending: { file: File; photo: Blob; path: string }[] = []
  for (const file of missing) {
    onProgress(`Preparing photos: ${pending.length} of ${missing.length} done…`)
    const photo = await preparePhoto(file, signal)
    if (!isSignedIn(userId)) throw new PhotoUploadError(ACCOUNT_CHANGED)
    pending.push({ file, photo, path: `${crypto.randomUUID()}.${PHOTO_EXTENSIONS[photo.type]}` })
  }
  let uploaded = 0
  const report = () => onProgress(`Uploading photos: ${uploaded} of ${pending.length} done…`)
  if (pending.length) report()

  const storage = accountClient(userId).storage.from(PHOTO_BUCKET)
  const results = await Promise.allSettled(
    pending.map(async ({ file, photo, path }) => {
      const { error } = await storage.upload(path, photo, {
        contentType: photo.type,
        upsert: false,
      })
      if (error) {
        // The file may have been stored although the answer was lost.
        removePhotos(userId, [path])
        throw error
      }
      paths.set(file, path)
      uploaded += 1
      report()
    }),
  )
  const failure = results.find((result) => result.status === 'rejected')
  if (failure) throw new PhotoUploadError(uploadErrorMessage(failure.reason, userId))
  return paths
}
