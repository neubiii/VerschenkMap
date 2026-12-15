import type { LatLngLiteral } from 'leaflet'
import type { ListingItem, Posting } from './listing'
import { isPostingSaved, toggleSavedPosting } from './savedPostings'

export type IconName =
  'item' | 'age' | 'distance' | 'address' | 'poster' | 'save' | 'saved' | 'external'

// Returns a copy of one of the icons DiscoveryMap renders hidden: Leaflet creates this content
// outside Vue's rendering, so the icon components can't be used here directly.
export type IconFactory = (name: IconName) => Node | string

const DAY = 86_400_000
const ITEM_NAMES = new Intl.ListFormat('en', { type: 'conjunction' })

// Built with DOM APIs rather than HTML strings, so titles, descriptions, addresses and poster names
// are never parsed as HTML.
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

function typeLabel(posting: Posting) {
  return posting.items.length === 1 ? 'Free item' : 'Free items'
}

export function markerLabel(posting: Posting) {
  const posted = `posted ${postingAge(posting.createdAt)}`
  const [item, ...others] = posting.items
  if (others.length === 0) return `${typeLabel(posting)}: ${item.title}, ${posted}`
  return `${typeLabel(posting)}, ${itemCountText(posting.items.length)}: ${itemNames(posting.items)}, ${posted}`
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
  ]
  if (posting.pickupAddress) facts.push(['address', `Pickup: ${posting.pickupAddress}`])
  facts.push([
    'poster',
    posting.posterName ? `Offered by ${posting.posterName}` : 'Offered anonymously',
  ])
  return element(
    'ul',
    'listing-facts',
    ...facts.map(([name, text]) => element('li', '', icon(name), text)),
  )
}

// Coordinates rather than the address: the pin is authoritative, and the address is the donor's own
// text.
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

  return element('div', 'listing-actions', save, directions, saveStatus)
}

// Only created when a preview opens, and loaded lazily, so markers alone download no photos.
function photo(url: string, alt: string) {
  const image = element('img', 'listing-photo')
  image.src = url
  image.alt = alt
  image.loading = 'lazy'
  image.decoding = 'async'
  return image
}

// Photos and descriptions are optional.
function itemDetails(item: ListingItem) {
  const details: Node[] = []
  if (item.photoUrl) details.push(photo(item.photoUrl, `Photo of ${item.title}`))
  if (item.description) details.push(element('p', 'listing-item-description', item.description))
  return details
}

// The selected preview (popup): every item and the actions.
export function postingPreview(posting: Posting, distance: string, icon: IconFactory) {
  const [item, ...others] = posting.items
  const preview = element(
    'div',
    'listing-preview',
    element('p', 'listing-preview-type', typeLabel(posting)),
    element('h2', 'listing-preview-title', previewTitle(posting)),
  )
  // A posting has either a group photo or item photos, never both.
  if (posting.groupPhotoUrl) {
    preview.append(photo(posting.groupPhotoUrl, `Photo of ${itemNames(posting.items)}`))
  }
  if (others.length === 0) {
    preview.append(...itemDetails(item))
  } else {
    const entries = posting.items.map((entry) =>
      element('li', '', element('p', 'listing-item-title', entry.title), ...itemDetails(entry)),
    )
    preview.append(element('ul', 'listing-preview-items', ...entries))
  }
  preview.append(postingFacts(posting, distance, icon), postingActions(posting, icon))
  return preview
}

// Hover summarises a posting without item names or actions; selection shows the full preview.
export function hoverCard(posting: Posting, distance: string, icon: IconFactory) {
  const summary = element('p', 'listing-card-summary', itemCountText(posting.items.length))
  return element('div', 'listing-card', summary, postingFacts(posting, distance, icon))
}
