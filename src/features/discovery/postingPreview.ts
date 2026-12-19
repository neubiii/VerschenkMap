import type { LatLngLiteral } from 'leaflet'
import type { ReportOutcome } from './collectionReport'
import type { ListingItem, Posting } from './listing'
import { isPostingSaved, toggleSavedPosting } from './savedPostings'

export type IconName =
  'item' | 'age' | 'distance' | 'address' | 'poster' | 'save' | 'saved' | 'external'

// Returns a copy of one of the icons DiscoveryMap renders hidden: Leaflet creates this content
// outside Vue's rendering, so the icon components can't be used here directly.
export type IconFactory = (name: IconName) => Node | string

export type PendingReport = { sendThanks: boolean; outcome: Promise<ReportOutcome> }

// Reports items collected, as the account signed in when the preview opened. `pending` is a report
// of the item sent from an earlier preview and not answered yet.
export type ReportItem = {
  send: (item: ListingItem, sendThanks: boolean) => Promise<ReportOutcome>
  pending: (item: ListingItem) => PendingReport | undefined
}

export type SignInLink = { href: string; open: () => void }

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

function postingActions(posting: Posting, icon: IconFactory, signIn?: SignInLink) {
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

  const actions = element('div', 'listing-actions', save, directions, saveStatus)
  if (signIn) {
    const link = element('a', 'listing-action', 'Sign in to report an item you collected')
    link.href = signIn.href
    link.addEventListener('click', (event) => {
      event.preventDefault()
      signIn.open()
    })
    actions.append(link)
  }
  return actions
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

function button(text: string, className = 'listing-action') {
  const node = element('button', className, text)
  node.type = 'button'
  return node
}

export function reportMessage(outcome: ReportOutcome, item: ListingItem, requestedThanks: boolean) {
  const title = `“${item.title}”`
  switch (outcome.status) {
    case 'reported': {
      if (outcome.dismissed) {
        return outcome.listed
          ? `You reported ${title} before, but the giver said it’s still there. It can’t be reported again.`
          : `You reported ${title} before. It’s no longer available, so it was removed from the map.`
      }
      const thanks = outcome.sendThanks ? ' The giver will see your thanks.' : ''
      // A repeated report keeps the choice stored with the first one.
      const earlier =
        outcome.sendThanks === requestedThanks
          ? ''
          : ' You had reported it before, so your earlier thanks choice was kept.'
      return `Thanks for reporting ${title}. It’s no longer shown on the map.${thanks}${earlier}`
    }
    case 'own-item':
      return `${title} is in one of your own postings. Mark it taken in My postings instead.`
    case 'unavailable':
      return `${title} is no longer available, so it was removed from the map.`
    case 'rate-limited':
      return 'You’ve reported 10 items in the last 24 hours, the most allowed. Try again later.'
    case 'signed-out':
      return `Your sign-in has ended. Sign in again to report ${title}.`
    case 'rejected':
      return 'The server didn’t accept the report. Reload the page and try again.'
    case 'unconfirmed':
      return `Your report of ${title} couldn’t be confirmed. Trying again is safe: it’s only counted once.`
  }
}

// "I collected this", then an inline confirmation with an optional thank-you. Only one change at a
// time: a report in flight ignores further clicks.
function collectAction(item: ListingItem, report: ReportItem) {
  const open = button('I collected this')
  open.append(element('span', 'visually-hidden', `: ${item.title}`))
  const question = element(
    'p',
    'listing-note',
    `Report that you collected “${item.title}”? It will be removed from the map for everyone.`,
  )
  question.id = `collect-${item.id}-question`
  const thanks = element('input', '')
  thanks.type = 'checkbox'
  const thanksLabel = element('label', 'listing-check', thanks, 'Send the giver a thank-you')
  const confirm = button('Report as collected', 'listing-action listing-action-confirm')
  const cancel = button('Cancel')
  const panel = element('div', 'listing-collect-panel', question, thanksLabel, confirm, cancel)
  panel.setAttribute('role', 'group')
  panel.setAttribute('aria-labelledby', question.id)
  // Focused when the buttons are gone, so focus stays in the preview.
  const status = element('p', 'listing-note listing-collect-status')
  status.setAttribute('role', 'status')
  status.tabIndex = -1
  const action = element('div', 'listing-collect', open, status)
  let sending = false

  open.addEventListener('click', () => {
    status.textContent = ''
    open.replaceWith(panel)
    thanks.focus()
  })
  cancel.addEventListener('click', () => {
    if (sending) return
    status.textContent = ''
    confirm.textContent = 'Report as collected'
    thanks.disabled = false
    panel.replaceWith(open)
    open.focus()
  })
  async function settle({ sendThanks, outcome }: PendingReport) {
    sending = true
    // A retry repeats the choice the first attempt sent.
    thanks.checked = sendThanks
    thanks.disabled = true
    confirm.setAttribute('aria-disabled', 'true')
    cancel.setAttribute('aria-disabled', 'true')
    status.textContent = 'Reporting…'
    const answer = await outcome
    sending = false
    confirm.removeAttribute('aria-disabled')
    cancel.removeAttribute('aria-disabled')
    status.textContent = reportMessage(answer, item, sendThanks)
    if (answer.status === 'unconfirmed') {
      confirm.textContent = 'Try again'
      return
    }
    const hadFocus = panel.contains(document.activeElement)
    panel.remove()
    if (hadFocus) status.focus({ preventScroll: true })
  }
  confirm.addEventListener('click', () => {
    if (sending) return
    const sendThanks = thanks.checked
    void settle({ sendThanks, outcome: report.send(item, sendThanks) })
  })
  // A preview reopened while its report is unanswered shows that report instead of offering it again.
  const pending = report.pending(item)
  if (pending) {
    open.replaceWith(panel)
    void settle(pending)
  }
  return action
}

// The selected preview (popup): every item and the actions. Without `collect`, as on the account's
// own postings, it offers no report.
export function postingPreview(
  posting: Posting,
  distance: string,
  icon: IconFactory,
  collect?: ReportItem | SignInLink,
) {
  const report = collect && 'send' in collect ? collect : undefined
  const signIn = collect && !('send' in collect) ? collect : undefined
  const itemActions = (entry: ListingItem) => (report ? [collectAction(entry, report)] : [])
  const [item, ...others] = posting.items
  const preview = element(
    'div',
    'listing-preview',
    element('p', 'listing-preview-type', typeLabel(posting)),
    element('h2', 'listing-preview-title', previewTitle(posting)),
  )
  // Leaflet takes a click for a map click, and closes the popup, when its target is no longer in
  // the popup, as after a button replaces itself.
  preview.addEventListener('click', (event) => event.stopPropagation())
  // A posting has either a group photo or item photos, never both.
  if (posting.groupPhotoUrl) {
    preview.append(photo(posting.groupPhotoUrl, `Photo of ${itemNames(posting.items)}`))
  }
  if (others.length === 0) {
    preview.append(...itemDetails(item), ...itemActions(item))
  } else {
    const entries = posting.items.map((entry) =>
      element(
        'li',
        '',
        element('p', 'listing-item-title', entry.title),
        ...itemDetails(entry),
        ...itemActions(entry),
      ),
    )
    preview.append(element('ul', 'listing-preview-items', ...entries))
  }
  preview.append(postingFacts(posting, distance, icon), postingActions(posting, icon, signIn))
  return preview
}

// Hover summarises a posting without item names or actions; selection shows the full preview.
export function hoverCard(posting: Posting, distance: string, icon: IconFactory) {
  const summary = element('p', 'listing-card-summary', itemCountText(posting.items.length))
  return element('div', 'listing-card', summary, postingFacts(posting, distance, icon))
}
