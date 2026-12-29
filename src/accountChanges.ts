import { shallowReactive } from 'vue'

export type ChangedData = 'postings' | 'reports' | 'saved'

// Only counts of answered changes, in memory. A read that overlaps a change may miss it, so views read
// again once it is answered: whatever the answer, and even if the view that sent it is gone.
const answered = shallowReactive(new Map<string, number>())

// Postings and reports show in other accounts' views too, so a change sent before an account switch
// also counts for the account signed in since. Saved postings concern only their own account.
function keyOf(userId: string | undefined, data: ChangedData) {
  return data === 'saved' ? `saved/${userId}` : data
}

export async function trackChange<T>(userId: string, data: ChangedData, change: Promise<T>) {
  try {
    return await change
  } finally {
    const key = keyOf(userId, data)
    answered.set(key, (answered.get(key) ?? 0) + 1)
  }
}

export function answeredChanges(userId: string | undefined, ...data: ChangedData[]) {
  return data.reduce((total, kind) => total + (answered.get(keyOf(userId, kind)) ?? 0), 0)
}
