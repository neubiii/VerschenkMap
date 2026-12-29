import { accessTokenOf } from '@/supabase'
import { normalizePhoto } from './normalizePhoto'
import { MAX_ITEMS } from './postingDraft'

// The limit of api/analyze-items.ts, below Vercel's request limit; posting photos may be 5 MiB.
export const AI_PHOTO_MAX_BYTES = 4 * 1024 * 1024
// Longer than the endpoint's own Supabase and model timeouts together.
const TIMEOUT_MS = 60_000

export type ItemSuggestion = { title: string; description: string }

export type SuggestionOutcome =
  { status: 'suggested'; items: ItemSuggestion[] } | { status: 'failed'; message: string }

const MESSAGES = {
  signIn: 'Your sign-in has expired. Sign in again to get suggestions.',
  tooLarge:
    'This photo is too large for suggestions. Choose one up to 4 MB, or add the items yourself.',
  unreadable:
    'This photo couldn’t be analysed. Try another JPEG, PNG or WebP photo, or add the items yourself.',
  accountLimit:
    'You’ve used your 10 suggestions for today. More are available after midnight UTC; until then, add the items yourself.',
  quota: 'Suggestions have reached today’s limit. Try again tomorrow, or add the items yourself.',
  rateLimited:
    'Too many suggestion requests right now. Try again later, or add the items yourself.',
  timeout: 'Suggestions took too long. Try again, or add the items yourself.',
  malformed: 'The suggestions couldn’t be read. Try again, or add the items yourself.',
  unavailable:
    'Suggestions aren’t available right now. Try again later, or add the items yourself.',
}

function failed(message: string): SuggestionOutcome {
  return { status: 'failed', message }
}

async function rateLimitMessage(response: Response) {
  const body: unknown = await response.json().catch(() => undefined)
  const code = typeof body === 'object' && body !== null && 'error' in body ? body.error : undefined
  if (code === 'account_quota_exhausted') return MESSAGES.accountLimit
  if (code === 'ai_quota_exhausted') return MESSAGES.quota
  return MESSAGES.rateLimited
}

function messageFor(status: number) {
  switch (status) {
    case 401:
      return MESSAGES.signIn
    case 413:
      return MESSAGES.tooLarge
    case 400:
    case 415:
      return MESSAGES.unreadable
    case 408:
    case 504:
      return MESSAGES.timeout
    case 502:
      return MESSAGES.malformed
    default:
      return MESSAGES.unavailable
  }
}

function isSuggestion(item: unknown): item is ItemSuggestion {
  return (
    typeof item === 'object' &&
    item !== null &&
    'title' in item &&
    typeof item.title === 'string' &&
    'description' in item &&
    typeof item.description === 'string'
  )
}

function toSuggestions(body: unknown) {
  if (typeof body !== 'object' || body === null || !('items' in body)) return undefined
  const { items } = body
  if (!Array.isArray(items) || !items.every(isSuggestion)) return undefined
  return items.slice(0, MAX_ITEMS)
}

// The photo goes straight to the endpoint, never through Storage, as the account that asked.
// Never throws: every failure, an abort included, is a failed outcome.
export async function suggestItems(
  photo: File,
  userId: string,
  signal: AbortSignal,
): Promise<SuggestionOutcome> {
  let image: Blob
  try {
    image = await normalizePhoto(photo, AI_PHOTO_MAX_BYTES, signal)
  } catch {
    return failed(MESSAGES.unreadable)
  }

  let token: string
  try {
    token = await accessTokenOf(userId)
  } catch {
    return failed(MESSAGES.signIn)
  }

  try {
    const response = await fetch('/api/analyze-items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': image.type },
      body: image,
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    })
    if (response.status === 429) return failed(await rateLimitMessage(response))
    if (!response.ok) return failed(messageFor(response.status))
    const items = toSuggestions(await response.json())
    return items ? { status: 'suggested', items } : failed(MESSAGES.malformed)
  } catch (error) {
    if (error instanceof SyntaxError) return failed(MESSAGES.malformed)
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
    return failed(timedOut ? MESSAGES.timeout : MESSAGES.unavailable)
  }
}
