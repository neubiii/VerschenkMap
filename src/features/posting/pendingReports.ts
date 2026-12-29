import { shallowRef } from 'vue'
import { accountClient } from '@/supabase'

// Collection reports waiting for their owner: not dismissed, on items not marked as taken. Kept by
// account, so a count never shows for another; in memory only.
const pending = shallowRef<{ userId: string; count: number }>()
// The latest read, kept once answered. Unset while Profile's loaded postings supply the count.
let request: AbortController | undefined

export function pendingReportCount(userId: string | undefined) {
  return pending.value && pending.value.userId === userId ? pending.value.count : 0
}

// For a count known from the account's loaded postings, which outdates one still being read.
export function setPendingReports(userId: string, count: number) {
  request?.abort()
  request = undefined
  pending.value = { userId, count }
}

// A failed read keeps the last known count.
export async function refreshPendingReports(userId: string | undefined) {
  request?.abort()
  request = undefined
  if (pending.value?.userId !== userId) pending.value = undefined
  if (!userId) return

  const current = new AbortController()
  request = current
  try {
    // Row Level Security leaves only reports on the account's own items, at most one active each.
    const { count, error } = await accountClient(userId)
      .from('collection_reports')
      .select('id, posting_items!inner(id)', { count: 'exact', head: true })
      .is('dismissed_at', null)
      .eq('posting_items.status', 'available')
      .abortSignal(current.signal)
    if (current === request && !error && count !== null) pending.value = { userId, count }
  } catch {
    // As above.
  }
}

// If the owner leaves Profile while a change is being saved, the count read since then may miss it.
export async function recheckAfter<T>(userId: string, change: Promise<T>) {
  const outcome = await change
  if (request && pending.value?.userId === userId) void refreshPendingReports(userId)
  return outcome
}

export function pendingReportsText(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'} reported collected`
}
