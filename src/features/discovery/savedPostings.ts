// Saved postings live only in this browser's storage: there is no account and no sync between
// devices.
const STORAGE_KEY = 'verschenkmap.savedPostings'

function readSavedIds() {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return new Set(
      Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [],
    )
  } catch {
    // Storage blocked by privacy settings, or invalid JSON: start with nothing saved.
    return new Set<string>()
  }
}

const savedIds = readSavedIds()

export function isPostingSaved(id: string) {
  return savedIds.has(id)
}

// Returns whether the posting is saved afterwards.
export function toggleSavedPosting(id: string) {
  if (!savedIds.delete(id)) savedIds.add(id)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...savedIds]))
  } catch {
    // Storage unavailable: the change still lasts until the page reloads.
  }
  return savedIds.has(id)
}
