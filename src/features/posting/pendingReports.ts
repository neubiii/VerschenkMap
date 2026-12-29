import { shallowRef } from 'vue'
import { accountClient } from '@/supabase'

const pending = shallowRef<{ userId: string; count: number }>()
let request: AbortController | undefined

export function pendingReportCount(userId: string | undefined) {
  return pending.value && pending.value.userId === userId ? pending.value.count : 0
}

export function setPendingReports(userId: string, count: number) {
  request?.abort()
  request = undefined
  pending.value = { userId, count }
}

export async function refreshPendingReports(userId: string | undefined) {
  request?.abort()
  request = undefined
  if (pending.value?.userId !== userId) pending.value = undefined
  if (!userId) return

  const current = new AbortController()
  request = current
  try {
    // Row Level Security leaves only reports on the account's own items.
    const { count, error } = await accountClient(userId)
      .from('collection_reports')
      .select('id, posting_items!inner(id)', { count: 'exact', head: true })
      .is('dismissed_at', null)
      .eq('posting_items.status', 'available')
      .abortSignal(current.signal)
    if (current === request && !error && count !== null) pending.value = { userId, count }
  } catch {}
}

export function pendingReportsText(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'} reported collected`
}
