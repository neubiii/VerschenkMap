import { shallowReactive } from 'vue'

type ChangedData = 'postings' | 'reports' | 'saved'

// A read that overlaps a change may miss it, so views read again once it is answered, whatever
// the answer.
const answered = shallowReactive(new Map<string, number>())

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
