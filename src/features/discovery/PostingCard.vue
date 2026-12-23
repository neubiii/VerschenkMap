<script setup lang="ts">
import { PackageIcon } from '@lucide/vue'
import type { Posting } from './listing'
import { itemCountText, itemNames, postingAge, postingColor } from './postingText'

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

function open(event: MouseEvent) {
  if (event.currentTarget instanceof HTMLElement) emit('open', event.currentTarget)
}
</script>

<template>
  <article class="card" :style="{ '--card-color': postingColor(posting) }">
    <div class="tile" :class="{ 'tile-stacked': posting.items.length > 1 }">
      <div class="tile-top">
        <p class="age">Posted {{ postingAge(posting.createdAt) }}</p>
        <div v-if="$slots.corner" class="corner"><slot name="corner" /></div>
      </div>
      <div class="tile-main">
        <h2 class="count">{{ itemCountText(posting) }}</h2>
        <img v-if="photoUrl" class="thumb" :src="photoUrl" alt="" loading="lazy" decoding="async" />
        <span v-else class="thumb thumb-icon">
          <PackageIcon :size="22" aria-hidden="true" />
        </span>
      </div>
      <ul class="names">
        <li v-for="item in posting.items.slice(0, SHOWN_NAMES)" :key="item.id">{{ item.title }}</li>
        <li v-if="posting.items.length > SHOWN_NAMES" class="names-more">
          +{{ posting.items.length - SHOWN_NAMES }}
          <span class="visually-hidden">more</span>
        </li>
      </ul>
    </div>

    <div class="footer">
      <div class="facts">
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
  height: 100%;
  padding: 0.375rem;
  font-size: 0.875rem;
  line-height: 1.35;
  color: var(--color-ink);
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-container);
  transition:
    border-color var(--transition),
    box-shadow var(--transition);
}

.card:hover {
  border-color: var(--color-ink);
}

.tile {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.625rem;
  padding: 0.75rem;
  background: var(--card-color);
  border-radius: 0.9375rem;
}

/* The edges of further sheets below the tile: this posting holds more than one item. */
.tile-stacked {
  margin-bottom: 0.5rem;
  box-shadow:
    0 0.25rem 0 color-mix(in srgb, var(--card-color) 82%, black),
    0 0.5rem 0 color-mix(in srgb, var(--card-color) 64%, black);
}

.tile-top,
.tile-main {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
}

.tile-top {
  min-height: 2rem;
}

.age {
  margin: 0;
  padding: 0.25rem 0.75rem;
  font-size: 0.8125rem;
  font-weight: 600;
  background: var(--color-surface);
  border-radius: var(--radius-pill);
}

/* Above the button's stretched hit area. */
.corner {
  position: relative;
  z-index: 1;
}

.count {
  margin: 0;
  font-size: 1.625rem;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.03em;
}

.thumb {
  flex-shrink: 0;
  width: 4rem;
  height: 4rem;
  object-fit: cover;
  background: var(--color-surface);
  border-radius: 0.75rem;
}

/* The posting's marker on the map. */
.thumb-icon {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  color: var(--color-accent);
  background: var(--color-black);
  border-radius: 50%;
}

.names {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  margin: auto 0 0;
  padding: 0;
  list-style: none;
}

.names li {
  max-width: 100%;
  padding: 0.125rem 0.625rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid color-mix(in srgb, var(--card-color) 60%, black);
  border-radius: var(--radius-pill);
}

.names .names-more {
  font-weight: 600;
}

.footer {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 0.5rem 0.5rem 0.75rem;
}

.facts {
  min-width: 0;
}

.donor,
.place {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.donor {
  font-weight: 700;
  -webkit-line-clamp: 1;
}

.place {
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.view {
  flex-shrink: 0;
  padding-inline: 1rem;
}

/* The whole card opens the details. */
.view::after {
  position: absolute;
  inset: 0;
  content: '';
  border-radius: var(--radius-container);
}

/* A transform would shrink that area to the button in the middle of a press. */
.view:active {
  transform: none;
}
</style>
