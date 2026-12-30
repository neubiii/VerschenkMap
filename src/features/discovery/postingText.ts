import type { Posting } from './listing'

const DAY = 86_400_000
const ITEM_NAMES = new Intl.ListFormat('en', { type: 'conjunction' })

// Rounded, since a day with a clock change isn't 24 hours.
function daysSince(date: Date) {
  const startOfDay = (day: Date) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  return Math.round((startOfDay(new Date()) - startOfDay(date)) / DAY)
}

export function postingAge(date: Date) {
  const days = daysSince(date)
  if (days === 0) return 'today'
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

export function itemCountText({ items }: { items: unknown[] }) {
  return `${items.length} ${items.length === 1 ? 'item' : 'items'}`
}

export function itemNames({ items }: Posting) {
  return ITEM_NAMES.format(items.map((item) => item.title))
}

export function postingTitle(posting: Posting) {
  return posting.items.length === 1 ? posting.items[0].title : itemCountText(posting)
}

export function markerAge(date: Date) {
  const days = daysSince(date)
  return days === 0 ? 'Today' : `${days}d ago`
}

// Voice control finds a marker by its visible text, so the name has to contain it.
export function markerLabel(posting: Posting) {
  const age = markerAge(posting.createdAt)
  const posted = `posted ${postingAge(posting.createdAt)}${age === 'Today' ? '' : `, ${age}`}`
  if (posting.items.length === 1) return `Free item: ${posting.items[0].title}, ${posted}`
  return `Free items, ${itemCountText(posting)}: ${itemNames(posting)}, ${posted}`
}
