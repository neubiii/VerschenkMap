import type { Posting } from './listing'

const DAY = 86_400_000
const ITEM_NAMES = new Intl.ListFormat('en', { type: 'conjunction' })
const CARD_COLORS = ['peach', 'mint', 'lilac', 'sky', 'rose', 'butter']

// Derived from the id, so a posting has the same colour wherever and whenever it is shown.
export function postingColor(posting: Posting) {
  const sum = [...posting.id].reduce((total, char) => total + char.charCodeAt(0), 0)
  return `var(--color-card-${CARD_COLORS[sum % CARD_COLORS.length]})`
}

// Calendar days, so a listing posted late yesterday reads "1d ago" rather than "Today". Rounded
// because a day spanning a daylight-saving change is not exactly 24 hours.
export function daysSince(date: Date) {
  const startOfDay = (day: Date) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  return Math.round((startOfDay(new Date()) - startOfDay(date)) / DAY)
}

export function postingAge(date: Date) {
  const days = daysSince(date)
  if (days === 0) return 'today'
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

export function itemCountText({ items }: Posting) {
  return `${items.length} ${items.length === 1 ? 'item' : 'items'}`
}

export function itemNames({ items }: Posting) {
  return ITEM_NAMES.format(items.map((item) => item.title))
}

export function postingTitle(posting: Posting) {
  return posting.items.length === 1 ? posting.items[0].title : itemCountText(posting)
}

export function markerLabel(posting: Posting) {
  const posted = `posted ${postingAge(posting.createdAt)}`
  if (posting.items.length === 1) return `Free item: ${posting.items[0].title}, ${posted}`
  return `Free items, ${itemCountText(posting)}: ${itemNames(posting)}, ${posted}`
}
