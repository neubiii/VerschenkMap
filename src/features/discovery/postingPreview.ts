import type { LatLngLiteral } from 'leaflet'
import type { ListingItem, Posting } from './listing'
import { isPostingSaved, toggleSavedPosting } from './savedPostings'

export type IconName = 'item' | 'age' | 'distance' | 'poster' | 'save' | 'saved' | 'external'

// Returns a copy of one of the icons DiscoveryMap renders hidden: Leaflet creates this content
// outside Vue's rendering, so the icon components can't be used here directly.
export type IconFactory = (name: IconName) => Node | string

const DAY = 86_400_000
const ITEM_NAMES = new Intl.ListFormat('en', { type: 'conjunction' })

// Built with DOM APIs rather than HTML strings, so listing titles and poster names are never
// parsed as HTML.
function element<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className: string,
  ...content: (Node | string)[]
) {
  const node = document.createElement(tag)
  if (className) node.className = className
  node.append(...content)
  return node
}

// Calendar days, so a listing posted late yesterday reads "1d ago" rather than "Today". Rounded
// because a day spanning a daylight-saving change is not exactly 24 hours.
function daysSince(date: Date) {
  const startOfDay = (day: Date) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
  return Math.round((startOfDay(new Date()) - startOfDay(date)) / DAY)
}

function postingAge(date: Date) {
  const days = daysSince(date)
  if (days === 0) return 'today'
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

function itemCountText(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'}`
}

function itemNames(items: ListingItem[]) {
  return ITEM_NAMES.format(items.map((item) => item.title))
}

// Also the selected preview's accessible name.
export function previewTitle(posting: Posting) {
  const [item, ...others] = posting.items
  return others.length === 0 ? item.title : itemCountText(posting.items.length)
}

export function markerLabel(posting: Posting) {
  const posted = `posted ${postingAge(posting.createdAt)}`
  const [item, ...others] = posting.items
  if (others.length === 0) return `Demo item: ${item.title}, ${posted}`
  return `Demo items, ${itemCountText(posting.items.length)}: ${itemNames(posting.items)}, ${posted}`
}

export function markerContent(posting: Posting, icon: IconFactory) {
  const days = daysSince(posting.createdAt)
  const age = element('span', 'listing-age', days === 0 ? 'Today' : `${days}d ago`)
  return element('span', 'listing-marker', icon('item'), age)
}

// `distance` is the approximate distance text, which the map derives from its discovery centre.
function postingFacts(posting: Posting, distance: string, icon: IconFactory) {
  const facts: [IconName, string][] = [
    ['age', `Posted ${postingAge(posting.createdAt)}`],
    ['distance', distance],
    ['poster', posting.posterName ? `Offered by ${posting.posterName}` : 'Offered anonymously'],
  ]
  return element(
    'ul',
    'listing-facts',
    ...facts.map(([name, text]) => element('li', '', icon(name), text)),
  )
}

// Coordinates only: the map app shows the point without the app claiming an address for it.
function googleMapsUrl({ lat, lng }: LatLngLiteral) {
  const url = new URL('https://www.google.com/maps/search/')
  url.searchParams.set('api', '1')
  url.searchParams.set('query', `${lat.toFixed(6)},${lng.toFixed(6)}`)
  return url.href
}

function postingActions(posting: Posting, icon: IconFactory) {
  const save = element('button', 'listing-action listing-action-save')
  save.type = 'button'
  const saveStatus = element('p', 'listing-note')
  saveStatus.setAttribute('role', 'status')
  // A toggle button: aria-pressed carries the saved state, so the label must not change with it.
  const showSaved = (saved: boolean, changed: boolean) => {
    save.setAttribute('aria-pressed', String(saved))
    save.replaceChildren(icon(saved ? 'saved' : 'save'), 'Save posting')
    if (saved) saveStatus.textContent = 'Saved in this browser only.'
    else saveStatus.textContent = changed ? 'Removed from saved postings.' : ''
  }
  showSaved(isPostingSaved(posting.id), false)
  save.addEventListener('click', () => showSaved(toggleSavedPosting(posting.id), true))

  const newTab = element('span', 'visually-hidden', ' (opens in a new tab)')
  const directions = element('a', 'listing-action', icon('external'), 'Open in Google Maps', newTab)
  directions.href = googleMapsUrl(posting.position)
  directions.target = '_blank'
  directions.rel = 'noopener noreferrer'

  const demoNote = element('p', 'listing-note', 'Demo coordinates, not a real pickup location.')
  return element('div', 'listing-actions', save, directions, saveStatus, demoNote)
}

// The selected preview (popup): every item and the actions.
export function postingPreview(posting: Posting, distance: string, icon: IconFactory) {
  const preview = element(
    'div',
    'listing-preview',
    element('p', 'listing-preview-type', posting.items.length === 1 ? 'Demo item' : 'Demo items'),
    element('h2', 'listing-preview-title', previewTitle(posting)),
  )
  if (posting.items.length > 1) {
    const names = posting.items.map((item) => element('li', '', item.title))
    preview.append(element('ul', 'listing-preview-items', ...names))
  }
  preview.append(postingFacts(posting, distance, icon), postingActions(posting, icon))
  return preview
}

// Hover summarises a posting without item names or actions; selection shows the full preview.
export function hoverCard(posting: Posting, distance: string, icon: IconFactory) {
  const summary = element('p', 'listing-card-summary', itemCountText(posting.items.length))
  return element('div', 'listing-card', summary, postingFacts(posting, distance, icon))
}
