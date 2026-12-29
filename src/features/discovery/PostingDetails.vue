<script setup lang="ts">
import { computed, nextTick, reactive, ref, useTemplateRef, watch } from 'vue'
import type { LatLngLiteral } from 'leaflet'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  ExternalLinkIcon,
  MapPinIcon,
  PackageIcon,
  SignpostIcon,
  UserIcon,
  XIcon,
} from '@lucide/vue'
import CollectItem from './CollectItem.vue'
import { reportMessage, type PendingReport, type ReportItem } from './collectionReport'
import type { ListingItem, Posting } from './listing'
import { itemCountText, itemNames, postingAge } from './postingText'

const props = defineProps<{
  posting: Posting
  own: boolean
  // Approximate, from the map's discovery centre; left out where there is none.
  distance?: string
  // Left out for guests and on the account's own postings.
  report?: ReportItem
}>()

const emit = defineEmits<{ close: [] }>()

defineSlots<{
  // The save, remove or sign-in action, beside "Open in Google Maps".
  actions?: () => unknown
}>()

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

const index = ref(0)
const direction = ref<'previous' | 'next'>()
const item = computed(() => props.posting.items[index.value] ?? props.posting.items[0])

// Stays on the same item when another one is removed, and moves on to the next when it is the one.
watch(
  () => props.posting.items,
  (items, before) => {
    const kept = items.findIndex(({ id }) => id === before[index.value]?.id)
    index.value = kept === -1 ? Math.min(index.value, items.length - 1) : kept
  },
)

function show(step: -1 | 1) {
  const next = index.value + step
  if (next < 0 || next >= props.posting.items.length) return
  direction.value = step === 1 ? 'next' : 'previous'
  index.value = next
}

const failedPhotos = reactive(new Set<string>())
const photo = computed(() => {
  const { posting } = props
  const url = posting.groupPhotoUrl ?? item.value.photoUrl
  if (!url || failedPhotos.has(url)) return undefined
  return {
    url,
    alt: `Photo of ${posting.groupPhotoUrl ? itemNames(posting) : item.value.title}`,
  }
})

// Coordinates rather than the address: the pin is authoritative, and the address is the donor's own
// text.
function googleMapsUrl({ lat, lng }: LatLngLiteral) {
  const url = new URL('https://www.google.com/maps/search/')
  url.searchParams.set('api', '1')
  url.searchParams.set('query', `${lat.toFixed(6)},${lng.toFixed(6)}`)
  return url.href
}

// Reports by item. 'answered' has a final answer, so the item, if still listed, offers no report.
const reports = reactive(
  new Map<string, { status: 'sending' | 'unconfirmed' | 'answered'; sendThanks: boolean }>(),
)
const reportNotice = ref('')
const reportStatus = useTemplateRef<HTMLParagraphElement>('reportStatus')

const sentReport = computed(() => {
  const report = reports.get(item.value.id)
  return report && report.status !== 'answered'
    ? { status: report.status, sendThanks: report.sendThanks }
    : undefined
})

async function follow(reported: ListingItem, { sendThanks, outcome }: PendingReport) {
  reports.set(reported.id, { status: 'sending', sendThanks })
  reportNotice.value = `Reporting “${reported.title}”…`
  const answer = await outcome
  const status = answer.status === 'unconfirmed' ? 'unconfirmed' : 'answered'
  reports.set(reported.id, { status, sendThanks })
  reportNotice.value = reportMessage(answer, reported, sendThanks)
  await nextTick()
  // On small screens the notice is above the visible part.
  reportStatus.value?.scrollIntoView({ block: 'nearest' })
  // The focused button went away with its item or confirmation.
  if (document.activeElement === document.body) reportStatus.value?.focus()
}

function send(sendThanks: boolean) {
  if (!props.report) return
  const reported = item.value
  void follow(reported, { sendThanks, outcome: props.report.send(reported, sendThanks) })
}

function cancelReport() {
  reports.delete(item.value.id)
  reportNotice.value = ''
}

// Reports sent before these details opened and not answered yet.
for (const listed of props.posting.items) {
  const pending = props.report?.pending(listed)
  if (pending) void follow(listed, pending)
}
</script>

<template>
  <div class="details">
    <header class="header">
      <div>
        <h2 class="title">{{ itemCountText(posting) }}</h2>
        <p v-if="own" class="lead">
          This is your posting.
          <RouterLink :to="{ name: 'profile', query: { tab: 'posted' } }">
            Manage it in your profile
          </RouterLink>
        </p>
        <p v-else class="lead">Collected something? Report it, so others know it’s gone.</p>
      </div>
      <button
        class="icon-button compact"
        type="button"
        aria-label="Close"
        autofocus
        @click="emit('close')"
      >
        <XIcon :size="20" aria-hidden="true" />
      </button>
    </header>

    <div class="body">
      <p ref="reportStatus" :class="{ notice: reportNotice }" role="status" tabindex="-1">
        {{ reportNotice }}
      </p>

      <section class="item" aria-label="Items">
        <figure class="photo">
          <img
            v-if="photo"
            :key="photo.url"
            :src="photo.url"
            :alt="photo.alt"
            decoding="async"
            @error="failedPhotos.add(photo.url)"
          />
          <span v-else class="no-photo">
            <PackageIcon :size="40" :stroke-width="1.5" aria-hidden="true" />
            No photo
          </span>
          <figcaption v-if="photo && posting.groupPhotoUrl && posting.items.length > 1">
            One photo of all items
          </figcaption>
        </figure>

        <div :key="item.id" class="text" :class="direction && `text-${direction}`">
          <h3 class="item-title">{{ item.title }}</h3>
          <p v-if="item.description" class="description">{{ item.description }}</p>
          <CollectItem
            class="collect"
            v-if="report && reports.get(item.id)?.status !== 'answered'"
            :item="item"
            :sent="sentReport"
            @send="send"
            @cancel="cancelReport"
          />
        </div>

        <div v-if="posting.items.length > 1" class="pager">
          <button
            class="icon-button compact pager-button"
            type="button"
            aria-label="Previous item"
            :aria-disabled="index === 0 || undefined"
            @click="show(-1)"
          >
            <ChevronLeftIcon :size="20" aria-hidden="true" />
          </button>
          <p class="position" role="status">
            <span class="visually-hidden">Item </span>{{ index + 1
            }}<span aria-hidden="true">/</span><span class="visually-hidden"> of </span
            >{{ posting.items.length }}<span class="visually-hidden">: {{ item.title }}</span>
          </p>
          <button
            class="icon-button compact pager-button"
            type="button"
            aria-label="Next item"
            :aria-disabled="index === posting.items.length - 1 || undefined"
            @click="show(1)"
          >
            <ChevronRightIcon :size="20" aria-hidden="true" />
          </button>
        </div>
      </section>

      <dl class="facts">
        <div>
          <dt><UserIcon :size="16" aria-hidden="true" /> Offered by</dt>
          <dd>{{ posting.posterName ?? 'Anonymous' }}</dd>
        </div>
        <div>
          <dt><ClockIcon :size="16" aria-hidden="true" /> Posted</dt>
          <dd>{{ dateFormat.format(posting.createdAt) }}, {{ postingAge(posting.createdAt) }}</dd>
        </div>
        <div v-if="distance">
          <dt><MapPinIcon :size="16" aria-hidden="true" /> Distance</dt>
          <dd>{{ distance }}</dd>
        </div>
        <div>
          <dt><SignpostIcon :size="16" aria-hidden="true" /> Pickup</dt>
          <dd>{{ posting.pickupAddress ?? 'At the pin on the map' }}</dd>
        </div>
      </dl>
    </div>

    <div class="actions">
      <slot name="actions" />
      <a
        class="button button-primary"
        :href="googleMapsUrl(posting.position)"
        target="_blank"
        rel="noopener noreferrer"
      >
        <ExternalLinkIcon :size="18" aria-hidden="true" />
        Open in Google Maps<span class="visually-hidden"> (opens in a new tab)</span>
      </a>
    </div>
  </div>
</template>

<style scoped>
.details {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.header {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  justify-content: space-between;
  padding: 1.25rem 1.25rem 1.25rem 1.5rem;
  background: var(--color-accent-light);
}

.title {
  margin: 0;
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.03em;
}

.lead {
  margin: 0.375rem 0 0;
}

.lead a {
  font-weight: 600;
  color: inherit;
}

.body {
  flex: 1;
  min-height: 0;
  padding: 1.5rem;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.body > [role='status'] {
  margin: 0;
}

.body > .notice {
  margin-bottom: 1.25rem;
}

.item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1.25rem 1.75rem;
}

.pager {
  display: flex;
  grid-column: 1 / -1;
  gap: 0.75rem;
  align-items: center;
  justify-content: center;
}

.pager-button {
  --hover-color: var(--color-ink);
  --hover-background: var(--color-accent-hover);

  background: var(--color-accent);
}

.pager-button[aria-disabled='true'] {
  background: var(--color-subtle);
}

.position {
  min-width: 3rem;
  margin: 0;
  font-weight: 700;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.photo {
  align-self: start;
  margin: 0;
}

/* A fixed shape, so nothing moves when a photo loads or the item changes. Never cropped, since a
   group photo's items may lie at its edges. */
.photo img,
.no-photo {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  background: var(--color-accent-soft);
  border-radius: var(--radius-panel);
}

.photo img {
  object-fit: contain;
}

.no-photo {
  display: grid;
  gap: 0.5rem;
  place-content: center;
  justify-items: center;
  font-size: 0.875rem;
}

.photo figcaption {
  margin-top: 0.5rem;
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.text {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

/* At the photo's bottom edge while the text above leaves room. */
.collect {
  margin-top: auto;
}

/* The caption's height, so the bottom edge is the photo's. */
.photo:has(figcaption) + .text {
  padding-bottom: calc(0.5rem + 1.5 * 0.8125rem);
}

.text-next {
  animation: from-right var(--transition);
}

.text-previous {
  animation: from-left var(--transition);
}

@keyframes from-right {
  from {
    opacity: 0;
    transform: translateX(1rem);
  }
}

@keyframes from-left {
  from {
    opacity: 0;
    transform: translateX(-1rem);
  }
}

.item-title {
  margin: 0;
  font-size: 1.375rem;
  line-height: 1.25;
  letter-spacing: -0.015em;
  overflow-wrap: anywhere;
}

.description {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
  gap: 1rem 1.5rem;
  margin: 1.5rem 0 0;
  padding-top: 1.25rem;
  border-top: 1px solid var(--color-line);
}

.facts dt {
  display: flex;
  gap: 0.375rem;
  align-items: center;
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.facts dd {
  margin: 0.125rem 0 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  justify-content: flex-end;
  padding: 0.875rem 1.5rem calc(0.875rem + env(safe-area-inset-bottom));
  border-top: 1px solid var(--color-line);
}

@media (width < 48rem) {
  .header {
    padding: 1rem 1rem 1rem 1.25rem;
  }

  .title {
    font-size: 1.625rem;
  }

  .body {
    padding: 1rem 1.25rem 1.25rem;
  }

  .item {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 1rem;
  }

  .photo:has(figcaption) + .text {
    padding-bottom: 0;
  }

  .photo img,
  .no-photo {
    max-height: 40dvh;
  }

  .facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .actions {
    padding-inline: 1rem;
  }

  .actions > :deep(.button) {
    flex: 1 1 auto;
    gap: 0.375rem;
    padding-inline: 0.5rem;
    font-size: 0.875rem;
  }
}

/* Phones in landscape: leaves the height to the scrolling part. */
@media (height < 30rem) {
  .header {
    padding-block: 0.5rem;
  }

  .title {
    font-size: 1.25rem;
  }

  .lead {
    margin: 0;
  }

  .body {
    padding-block: 1rem;
  }

  .actions {
    padding-top: 0.5rem;
    padding-bottom: calc(0.5rem + env(safe-area-inset-bottom));
  }
}

/* A desktop window at high browser zoom: the header and actions would take the whole height, so
   everything scrolls together. */
@media (width < 30rem) and (height < 24rem) {
  .details {
    overflow-y: auto;
  }

  .body {
    flex: none;
    overflow: visible;
  }
}
</style>
