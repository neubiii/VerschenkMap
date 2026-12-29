import { accountClient } from '@/supabase'
import { toPosting, type NearbyPostingRow, type Posting } from './listing'

// A posting no longer listed keeps only its id and when it was saved: my_saved_postings returns no
// other details for it.
export type SavedPosting =
  | { status: 'listed'; id: string; savedAt: Date; own: boolean; posting: Posting }
  | { status: 'unavailable'; id: string; savedAt: Date }

// Saving and removing are idempotent, so after 'failed', which includes no answer, trying again is
// safe.
export type SaveOutcome = { status: 'saved' | 'removed' | 'unavailable' | 'signed-out' | 'failed' }

// A save or removal not answered yet.
export type SaveChange = { save: boolean; outcome: Promise<SaveOutcome> }

// 'unknown' when it couldn't be checked.
export type SaveState = 'loading' | 'unknown' | 'saved' | 'unsaved'

export function saveMessage(outcome: SaveOutcome, save: boolean) {
  switch (outcome.status) {
    case 'saved':
      return 'Saved to your Saved items.'
    case 'removed':
      return 'Removed from your Saved items.'
    case 'unavailable':
      return 'This posting is no longer available, so it can’t be saved.'
    case 'signed-out':
      return 'Your sign-in has ended. Sign in again to change your Saved items.'
    case 'failed':
      return save
        ? 'The posting couldn’t be saved. Trying again is safe.'
        : 'The posting couldn’t be removed from your Saved items. Trying again is safe.'
  }
}

type SavedPostingRow = { saved_at: string } & (
  (NearbyPostingRow & { own: boolean }) | { id: string; own: null; items: null }
)

const SIGNED_OUT = new Set(['42501', 'PGRST301', 'PGRST302', 'PGRST303'])

function toSavedPosting(row: SavedPostingRow): SavedPosting {
  const savedAt = new Date(row.saved_at)
  const posting = row.items === null ? undefined : toPosting(row)
  if (row.items === null || !posting) return { status: 'unavailable', id: row.id, savedAt }
  return { status: 'listed', id: row.id, savedAt, own: row.own, posting }
}

// `total` also counts saved postings beyond the newest ones the API returns at once.
export type SavedPostings = { entries: SavedPosting[]; total: number }

// Newest saved first, independent of the discovery area.
export async function fetchSavedPostings(
  userId: string,
  signal: AbortSignal,
): Promise<SavedPostings> {
  const { data, count, error } = await accountClient(userId)
    .rpc('my_saved_postings', undefined, { count: 'exact' })
    .abortSignal(signal)
  if (error) throw error
  // Without generated database types the client returns `any`; this is the function's result table.
  const rows: SavedPostingRow[] = data
  return { entries: rows.map(toSavedPosting), total: count ?? rows.length }
}

// Row Level Security limits the rows to the account; the filter repeats it so the index is used.
export async function isPostingSaved(userId: string, postingId: string, signal?: AbortSignal) {
  const query = accountClient(userId)
    .from('saved_postings')
    .select('posting_id')
    .eq('user_id', userId)
    .eq('posting_id', postingId)
  const { data, error } = await (signal ? query.abortSignal(signal) : query)
  if (error) throw error
  return data.length > 0
}

// A change without a clear answer may have been stored all the same.
async function checkChange(userId: string, postingId: string, save: boolean): Promise<SaveOutcome> {
  const saved = await isPostingSaved(userId, postingId).catch(() => undefined)
  if (saved !== save) return { status: 'failed' }
  return { status: save ? 'saved' : 'removed' }
}

export async function savePosting(userId: string, postingId: string): Promise<SaveOutcome> {
  try {
    const { error } = await accountClient(userId)
      .from('saved_postings')
      .insert({ posting_id: postingId })
    if (!error || error.code === '23505') return { status: 'saved' }
    // The posting was withdrawn.
    if (error.code === '23503') return { status: 'unavailable' }
    if (SIGNED_OUT.has(error.code)) return { status: 'signed-out' }
  } catch {
    // Checked below, as after an unclear answer.
  }
  return checkChange(userId, postingId, true)
}

export async function removeSavedPosting(userId: string, postingId: string): Promise<SaveOutcome> {
  try {
    const { error } = await accountClient(userId)
      .from('saved_postings')
      .delete()
      .eq('user_id', userId)
      .eq('posting_id', postingId)
    if (!error) return { status: 'removed' }
    if (SIGNED_OUT.has(error.code)) return { status: 'signed-out' }
  } catch {
    // Checked below, as after an unclear answer.
  }
  return checkChange(userId, postingId, false)
}
