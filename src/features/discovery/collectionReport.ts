import { accountClient } from '@/supabase'

export type ReportOutcome =
  | { status: 'reported'; sendThanks: boolean; dismissed: boolean; listed: boolean }
  | { status: 'own-item' | 'unavailable' | 'rate-limited' | 'signed-out' | 'rejected' }
  // No answer, or one that doesn't show what happened. Sending the same report again is safe: the
  // database keeps one report per item and account and answers a repeat with it.
  | { status: 'unconfirmed' }

type ReportRow = { saved_send_thanks: boolean; report_dismissed: boolean; item_listed: boolean }

// Only errors known to mean that this request stored nothing: report_collection refused it, or
// PostgREST did before calling it.
const REFUSALS: Record<string, Exclude<ReportOutcome['status'], 'reported' | 'unconfirmed'>> = {
  '23514': 'own-item',
  '55000': 'unavailable',
  P0002: 'unavailable',
  '54000': 'rate-limited',
  '42501': 'signed-out',
  PGRST301: 'signed-out',
  PGRST302: 'signed-out',
  PGRST303: 'signed-out',
  '22023': 'rejected',
  PGRST202: 'rejected',
  PGRST203: 'rejected',
}

// Sent as `userId` or not at all, so a report never goes out as an account signed in meanwhile.
export async function reportCollection(
  userId: string,
  itemId: string,
  sendThanks: boolean,
): Promise<ReportOutcome> {
  try {
    const { data, error } = await accountClient(userId).rpc('report_collection', {
      item_id: itemId,
      send_thanks: sendThanks,
    })
    if (error) {
      const status = REFUSALS[error.code]
      return status ? { status } : { status: 'unconfirmed' }
    }
    // Without generated database types the client returns `any`; this is the function's result.
    const [row, ...others]: ReportRow[] = data ?? []
    if (!row || others.length) return { status: 'unconfirmed' }
    return {
      status: 'reported',
      sendThanks: row.saved_send_thanks,
      dismissed: row.report_dismissed,
      listed: row.item_listed,
    }
  } catch {
    return { status: 'unconfirmed' }
  }
}

export function removesItem(outcome: ReportOutcome) {
  return outcome.status === 'unavailable' || (outcome.status === 'reported' && !outcome.listed)
}

// nearby_postings doesn't say whose a posting is; Row Level Security lets an account read only its
// own postings.
export async function fetchOwnPostingIds(userId: string) {
  const { data, error } = await accountClient(userId)
    .from('postings')
    .select('id')
    .eq('owner_id', userId)
  if (error) throw error
  const rows: { id: string }[] = data
  return new Set(rows.map(({ id }) => id))
}
