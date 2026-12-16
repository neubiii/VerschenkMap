<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { MapPinIcon, RotateCwIcon, SquarePlusIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import { fetchOwnPostings, type ItemStatus, type OwnPosting } from './ownPostings'

type PostingsState = { status: 'loading' | 'failed' } | { status: 'loaded'; postings: OwnPosting[] }

const STATUS_LABELS: Record<ItemStatus, string> = { available: 'Available' }

const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const state = shallowRef<PostingsState>({ status: 'loading' })
// The request in flight, aborted when a newer one starts or this section unmounts.
let request: AbortController | undefined

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })

const statusMessage = computed(() => {
  const current = state.value
  // A failure is reported by the alert below instead.
  if (current.status !== 'loaded')
    return current.status === 'loading' ? 'Loading your postings…' : ''
  const count = current.postings.length
  if (count === 0) return 'You haven’t published any postings yet.'
  return `${count} ${count === 1 ? 'posting' : 'postings'}, newest first.`
})

function itemCount(posting: OwnPosting) {
  const count = posting.items.length
  return `${count} ${count === 1 ? 'item' : 'items'}`
}

// Resets to loading first, so one account's postings are never shown while another's load.
async function loadPostings() {
  request?.abort()
  request = undefined
  state.value = { status: 'loading' }
  const userId = currentUser.value?.id
  if (!userId) return

  const current = new AbortController()
  request = current
  try {
    const postings = await fetchOwnPostings(userId, current.signal)
    if (current === request) state.value = { status: 'loaded', postings }
  } catch {
    if (current === request) state.value = { status: 'failed' }
  }
}

// The retry button disappears while loading, so focus moves to the section heading.
function retry() {
  heading.value?.focus()
  void loadPostings()
}

// Also when another account signs in, for example in another tab.
watch(() => currentUser.value?.id, loadPostings, { immediate: true })

onBeforeUnmount(() => {
  request?.abort()
  request = undefined
})
</script>

<template>
  <section class="my-postings" aria-labelledby="my-postings-heading">
    <h2 id="my-postings-heading" ref="heading" class="my-postings-title" tabindex="-1">
      My postings
    </h2>
    <p class="hint" role="status">{{ statusMessage }}</p>

    <div v-if="state.status === 'failed'" class="postings-error">
      <p class="field-error" role="alert">
        Your postings couldn’t be loaded. Check your connection and try again.
      </p>
      <button class="button" type="button" @click="retry">
        <RotateCwIcon :size="18" aria-hidden="true" />
        Try again
      </button>
    </div>

    <RouterLink
      v-else-if="state.status === 'loaded' && state.postings.length === 0"
      class="button button-primary"
      :to="{ name: 'post' }"
    >
      <SquarePlusIcon :size="18" aria-hidden="true" />
      Post free items
    </RouterLink>

    <ol v-else-if="state.status === 'loaded'" class="postings">
      <li v-for="posting in state.postings" :key="posting.id">
        <article class="panel posting" :aria-labelledby="`posting-${posting.id}`">
          <div>
            <h3 :id="`posting-${posting.id}`" class="posting-title">
              Published {{ dateFormat.format(posting.createdAt) }}
            </h3>
            <p class="hint">{{ itemCount(posting) }}</p>
          </div>

          <img
            v-if="posting.groupPhotoUrl"
            class="posting-photo"
            :src="posting.groupPhotoUrl"
            alt="Your photo of all items"
            loading="lazy"
            decoding="async"
          />

          <ol class="posting-items">
            <li v-for="item in posting.items" :key="item.id" class="posting-item">
              <img
                v-if="item.photoUrl"
                class="item-photo"
                :src="item.photoUrl"
                :alt="`Your photo of ${item.title}`"
                loading="lazy"
                decoding="async"
              />
              <div class="item-text">
                <h4 class="item-title">{{ item.title }}</h4>
                <p v-if="item.description" class="item-description">{{ item.description }}</p>
                <p class="item-status">{{ STATUS_LABELS[item.status] }}</p>
              </div>
            </li>
          </ol>

          <p class="posting-pickup">
            <MapPinIcon :size="16" aria-hidden="true" />
            <span v-if="posting.pickupAddress">Pickup: {{ posting.pickupAddress }}</span>
            <span v-else>No pickup address. Finders see the pickup spot as a pin on the map.</span>
          </p>
        </article>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.my-postings {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  margin-top: 2rem;
}

.my-postings-title {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.3;
}

/* Focus is moved here after "Try again"; it is not a control, so it needs no focus ring. */
.my-postings-title:focus {
  outline: none;
}

.postings-error {
  display: grid;
  gap: 0.5rem;
  justify-items: start;
}

.postings-error .field-error {
  margin: 0;
}

.postings {
  display: grid;
  gap: 1rem;
  width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}

.posting {
  display: grid;
  gap: 0.75rem;
}

.posting-title {
  margin: 0;
  font-size: 1.0625rem;
  line-height: 1.3;
}

/* A fixed shape, so the card has its final size before the photo loads. */
.posting-photo {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  max-height: 18rem;
  object-fit: contain;
  background: var(--color-sidebar);
  border-radius: 0.5rem;
}

.posting-items {
  display: grid;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.posting-item {
  display: flex;
  gap: 0.875rem;
  align-items: flex-start;
}

.posting-item + .posting-item {
  padding-top: 0.75rem;
  border-top: 1px solid var(--color-line);
}

.item-photo {
  flex-shrink: 0;
  width: 6rem;
  height: 6rem;
  object-fit: cover;
  background: var(--color-sidebar);
  border-radius: 0.5rem;
}

.item-text {
  min-width: 0;
}

.item-title {
  margin: 0;
  font-size: 1rem;
  overflow-wrap: anywhere;
}

/* Keeps the line breaks the poster typed. */
.item-description {
  margin: 0.125rem 0 0;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.item-status {
  display: inline-block;
  margin: 0.375rem 0 0;
  padding: 0 0.5rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-marker-item);
  border: 1px solid currentcolor;
  border-radius: 999px;
}

.posting-pickup {
  display: flex;
  gap: 0.375rem;
  align-items: flex-start;
  margin: 0;
  padding-top: 0.75rem;
  font-size: 0.875rem;
  color: var(--color-muted);
  overflow-wrap: anywhere;
  border-top: 1px solid var(--color-line);
}

/* Aligns the icon with the first line of text. */
.posting-pickup svg {
  flex-shrink: 0;
  margin-top: 0.1875rem;
}

@media (width < 48rem) {
  .my-postings {
    margin-top: 1.5rem;
  }

  .item-photo {
    width: 4.5rem;
    height: 4.5rem;
  }
}
</style>
