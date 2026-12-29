<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { MapIcon, PackageIcon, RotateCwIcon } from '@lucide/vue'
import { answeredChanges } from '@/accountChanges'
import { useAuthStore } from '@/features/auth/authStore'
import { fetchCollectedItems, type CollectedItemsState } from './collectedItems'

const emit = defineEmits<{ state: [state: CollectedItemsState] }>()

const { currentUser } = storeToRefs(useAuthStore())
const heading = useTemplateRef<HTMLHeadingElement>('heading')
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const state = shallowRef<CollectedItemsState>({ status: 'loading' })
const failedPhotos = reactive(new Set<string>())
let request: AbortController | undefined

const statusMessage = computed(() => {
  const current = state.value
  // A failure is reported by the alert below instead.
  if (current.status !== 'loaded')
    return current.status === 'loading' ? 'Loading your collected items…' : ''
  const { items, total } = current
  if (total === 0) return 'You have no collected items yet.'
  if (items.length < total) return `The newest ${items.length} of ${total} collected items.`
  return `${total} collected ${total === 1 ? 'item' : 'items'}, newest first.`
})

watch(state, (current) => emit('state', current))

// Keeps what is shown until the items arrive, and if they can't be read.
async function read() {
  request?.abort()
  request = undefined
  const userId = currentUser.value?.id
  if (!userId) return

  const current = new AbortController()
  request = current
  try {
    const collected = await fetchCollectedItems(userId, current.signal)
    if (current === request) state.value = { status: 'loaded', userId, ...collected }
  } catch {
    if (current === request && state.value.status === 'loading') state.value = { status: 'failed' }
  }
}

// Resets to loading first, so one account's items are never shown while another's load.
function load() {
  state.value = { status: 'loading' }
  void read()
}

// The retry button disappears while loading, so focus moves to the heading.
function retry() {
  heading.value?.focus()
  load()
}

watch(
  [
    () => currentUser.value?.id,
    () => answeredChanges(currentUser.value?.id, 'reports', 'postings'),
  ],
  ([userId], [before]) => {
    if (userId && userId === before) void read()
    else load()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  request?.abort()
  request = undefined
})
</script>

<template>
  <section aria-labelledby="collected-items-heading">
    <h2 id="collected-items-heading" ref="heading" class="heading" tabindex="-1">Taken items</h2>
    <div class="status">
      <p class="hint" role="status">{{ statusMessage }}</p>
      <p v-if="state.status === 'loaded' && state.total" class="hint">
        Items you reported collecting. One disappears if its giver withdraws the posting or
        dismisses your report.
      </p>
    </div>

    <div v-if="state.status === 'loading'" class="item-grid" aria-hidden="true">
      <div v-for="n in 3" :key="n" class="skeleton"></div>
    </div>

    <div v-else-if="state.status === 'failed'" class="panel list-message">
      <p class="field-error" role="alert">
        Your collected items couldn’t be loaded. Check your connection and try again.
      </p>
      <button class="button button-secondary" type="button" @click="retry">
        <RotateCwIcon :size="18" aria-hidden="true" />
        Try again
      </button>
    </div>

    <div v-else-if="state.items.length === 0" class="panel list-message">
      <span class="list-message-icon"><PackageIcon :size="24" aria-hidden="true" /></span>
      <p>When you pick something up, choose “I collected this” on the item to keep it here.</p>
      <RouterLink class="button button-primary" :to="{ name: 'explore' }">
        <MapIcon :size="18" aria-hidden="true" />
        Explore free items
      </RouterLink>
    </div>

    <ul v-else class="item-grid items">
      <li v-for="item in state.items" :key="item.id" class="item-card">
        <img
          v-if="item.photoUrl && !failedPhotos.has(item.photoUrl)"
          :key="item.photoUrl"
          class="photo"
          :src="item.photoUrl"
          :alt="`Photo of ${item.title}`"
          loading="lazy"
          decoding="async"
          @error="failedPhotos.add(item.photoUrl)"
        />
        <span v-else class="photo no-photo">
          <PackageIcon :size="32" :stroke-width="1.5" aria-hidden="true" />
          No photo
        </span>
        <p class="item-tag on-photo">
          <span class="visually-hidden">Reported collected on </span>
          <time :datetime="item.reportedAt.toISOString()">
            {{ dateFormat.format(item.reportedAt) }}
          </time>
        </p>
        <div class="text">
          <h3 class="title">{{ item.title }}</h3>
          <p v-if="item.description" class="description">{{ item.description }}</p>
          <p class="hint giver">Offered by {{ item.posterName ?? 'Anonymous' }}</p>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.heading {
  margin: 0 0 0.25rem;
  font-size: 1.25rem;
  line-height: 1.3;
}

.status {
  margin-bottom: 1.25rem;
}

.items {
  margin: 0;
  padding: 0;
  list-style: none;
}

.photo {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  background: var(--color-subtle);
  border-radius: var(--radius-tile);
}

.no-photo {
  display: grid;
  gap: 0.25rem;
  place-content: center;
  justify-items: center;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.text {
  display: flex;
  flex: 1;
  flex-direction: column;
  padding: 0.625rem 0.375rem 0.375rem;
}

.title {
  margin: 0;
  font-size: 1rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

/* Keeps the line breaks the poster typed. */
.description {
  margin: 0.25rem 0 0;
  font-size: 0.9375rem;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.giver {
  margin-top: auto;
  padding-top: 0.625rem;
  overflow-wrap: anywhere;
}

@media (width < 36rem) {
  .photo {
    aspect-ratio: 2;
  }
}
</style>
