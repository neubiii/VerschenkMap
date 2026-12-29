<script setup lang="ts">
import { ref } from 'vue'
import { PackageIcon } from '@lucide/vue'
import type { Posting } from './listing'
import { itemCountText, itemNames, postingAge } from './postingText'

defineProps<{
  posting: Posting
  // Where it is: the approximate distance on the map, the pickup address in Saved items.
  place?: string
  photoUrl?: string
}>()

const emit = defineEmits<{
  // With the button, for returning focus to it.
  open: [opener: HTMLElement]
}>()

defineSlots<{
  corner?: () => unknown
}>()

const SHOWN_NAMES = 2

const failedPhoto = ref<string>()

function shownNames({ items }: Posting) {
  const names = items.slice(0, SHOWN_NAMES).map(({ title }) => title)
  return (items.length > SHOWN_NAMES ? [...names, '…'] : names).join(', ')
}

function open(event: MouseEvent) {
  if (event.currentTarget instanceof HTMLElement) emit('open', event.currentTarget)
}
</script>

<template>
  <article class="card">
    <div class="top">
      <p class="age">Posted {{ postingAge(posting.createdAt) }}</p>
      <div v-if="$slots.corner" class="corner"><slot name="corner" /></div>
    </div>

    <div class="main">
      <div class="contents">
        <h2 class="count">{{ itemCountText(posting) }}</h2>
        <p class="names">{{ shownNames(posting) }}</p>
      </div>
      <img
        v-if="photoUrl && photoUrl !== failedPhoto"
        :key="photoUrl"
        class="thumb"
        :src="photoUrl"
        alt=""
        loading="lazy"
        decoding="async"
        @error="failedPhoto = photoUrl"
      />
      <span v-else class="thumb thumb-icon">
        <PackageIcon :size="22" aria-hidden="true" />
      </span>
    </div>

    <div class="footer">
      <div class="facts">
        <p class="donor-label">Offered by</p>
        <p class="donor">{{ posting.posterName ?? 'Anonymous' }}</p>
        <p v-if="place" class="place">{{ place }}</p>
      </div>
      <button class="button button-primary view" type="button" @click="open">
        View details
        <span class="visually-hidden">: {{ itemNames(posting) }}</span>
      </button>
    </div>
  </article>
</template>

<style scoped>
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  height: 100%;
  padding: 0.875rem;
  font-size: 0.875rem;
  line-height: 1.35;
  color: var(--color-ink);
  background: var(--color-accent-light);
  border: 1px solid var(--color-accent);
  border-radius: var(--radius-panel);
  transition: border-color var(--transition);
}

.card:hover {
  border-color: var(--color-ink);
}

.top,
.main,
.footer {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
}

.age,
.count,
.names,
.donor-label,
.donor,
.place {
  margin: 0;
}

.age,
.donor-label,
.place {
  font-size: 0.8125rem;
  color: var(--color-muted);
}

/* Above the button's stretched hit area. */
.corner {
  position: relative;
  z-index: 1;
}

.main {
  align-items: flex-start;
}

.contents,
.facts {
  min-width: 0;
}

.count {
  font-size: 1.625rem;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.03em;
}

.names,
.place {
  display: -webkit-box;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.names {
  margin-top: 0.375rem;
  font-size: 0.9375rem;
}

.donor {
  overflow: hidden;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.thumb {
  flex-shrink: 0;
  width: 4rem;
  height: 4rem;
  object-fit: cover;
  background: var(--color-surface);
  border-radius: var(--radius-control);
}

/* The posting's marker on the map. */
.thumb-icon {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  color: var(--color-black);
  background: var(--color-accent);
  border: 1px solid var(--color-black);
  border-radius: 50%;
}

.footer {
  align-items: flex-end;
  margin-top: auto;
  padding-top: 0.5rem;
}

.view {
  --hover-scale: none;
  --press-scale: none;

  flex-shrink: 0;
  padding-inline: 1rem;
}

/* The whole card opens the details. Scaling the button would shrink that area to it. */
.view::after {
  position: absolute;
  inset: 0;
  content: '';
  border-radius: var(--radius-panel);
}
</style>
