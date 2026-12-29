import { shallowReactive } from 'vue'

export type AccountData = 'postings' | 'reports' | 'saved'

// Only counts, by account and kind of data, in memory. A read that overlaps a change may miss it, so
// views read again once it is answered: whatever the answer, and even if the view that sent it is gone.
const changes = shallowReactive(new Map<string, { pending: number; answered: number }>())

function changesOf(key: string) {
  return changes.get(key) ?? { pending: 0, answered: 0 }
}

export async function trackChange<T>(userId: string, data: AccountData, change: Promise<T>) {
  const key = `${userId}/${data}`
  const { pending, answered } = changesOf(key)
  changes.set(key, { pending: pending + 1, answered })
  try {
    return await change
  } finally {
    const now = changesOf(key)
    changes.set(key, { pending: now.pending - 1, answered: now.answered + 1 })
  }
}

export function hasPendingChanges(userId: string | undefined, data: AccountData) {
  return changesOf(`${userId}/${data}`).pending > 0
}

export function answeredChanges(userId: string | undefined, ...data: AccountData[]) {
  return data.reduce((total, kind) => total + changesOf(`${userId}/${kind}`).answered, 0)
}
