import { accountClient } from '@/supabase'
import type { ListingItem } from './listing'

type ReportOutcome =
  | { status: 'reported'; sendThanks: boolean; dismissed: boolean; listed: boolean }
  | { status: 'own-item' | 'unavailable' | 'rate-limited' | 'signed-out' | 'rejected' }
  // Sending the same report again is safe: the database keeps one per item and account.
  | { status: 'unconfirmed' }

type ReportRow = { saved_send_thanks: boolean; report_dismissed: boolean; item_listed: boolean }

// Only errors known to mean that this request stored nothing.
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

export type PendingReport = { sendThanks: boolean; outcome: Promise<ReportOutcome> }

export type ReportItem = {
  send: (item: ListingItem, sendThanks: boolean) => Promise<ReportOutcome>
  pending: (item: ListingItem) => PendingReport | undefined
}

export function reportTracker() {
  const pending = new Map<string, PendingReport>()
  return (
    userId: string,
    send: (item: ListingItem, sendThanks: boolean) => Promise<ReportOutcome>,
  ): ReportItem => ({
    send: (item, sendThanks) => {
      const key = `${userId}/${item.id}`
      const outcome = send(item, sendThanks)
      const entry = { sendThanks, outcome }
      pending.set(key, entry)
      void outcome.finally(() => {
        if (pending.get(key) === entry) pending.delete(key)
      })
      return outcome
    },
    pending: (item) => pending.get(`${userId}/${item.id}`),
  })
}

export function reportMessage(outcome: ReportOutcome, item: ListingItem, requestedThanks: boolean) {
  const title = `“${item.title}”`
  switch (outcome.status) {
    case 'reported': {
      if (outcome.dismissed) {
        return outcome.listed
          ? `You reported ${title} before, but the giver said it’s still there. It can’t be reported again.`
          : `You reported ${title} before. It’s no longer available, so it was removed from the map.`
      }
      const thanks = outcome.sendThanks ? ' The giver will see your thanks.' : ''
      const earlier =
        outcome.sendThanks === requestedThanks
          ? ''
          : ' You had reported it before, so your earlier thanks choice was kept.'
      return `Thanks for reporting ${title}. It’s no longer shown on the map.${thanks}${earlier}`
    }
    case 'own-item':
      return `${title} is in one of your own postings. Mark it taken in your profile instead.`
    case 'unavailable':
      return `${title} is no longer available, so it was removed from the map.`
    case 'rate-limited':
      return 'You’ve reported 10 items in the last 24 hours, the most allowed. Try again later.'
    case 'signed-out':
      return `Your sign-in has ended. Sign in again to report ${title}.`
    case 'rejected':
      return 'The server didn’t accept the report. Reload the page and try again.'
    case 'unconfirmed':
      return `Your report of ${title} couldn’t be confirmed. Trying again is safe: it’s only counted once.`
  }
}

// The API caps the answer, so only a listed id is certain. report_collection still refuses own
// items.
export async function fetchOwnPostingIds(userId: string, signal: AbortSignal) {
  const { data, error } = await accountClient(userId)
    .from('postings')
    .select('id')
    .eq('owner_id', userId)
    .order('created_at', { ascending: false })
    .abortSignal(signal)
  if (error) throw error
  const rows: { id: string }[] = data
  return new Set(rows.map(({ id }) => id))
}
