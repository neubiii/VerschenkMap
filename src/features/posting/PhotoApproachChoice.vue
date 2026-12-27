<script setup lang="ts">
import { ArmchairIcon, BookIcon, LampIcon } from '@lucide/vue'
import { PHOTO_APPROACH_LABELS, type PhotoApproach } from './postingDraft'

defineProps<{
  current?: PhotoApproach
}>()

defineEmits<{
  choose: [approach: PhotoApproach]
}>()

const OPTIONS = [
  {
    approach: 'group',
    description:
      'One photo shows everything, then you describe each item. AI can suggest the items.',
  },
  {
    approach: 'individual',
    description: 'Each item gets its own photo and text. Also the way to post without photos.',
  },
] as const

const PICTURED = [LampIcon, ArmchairIcon, BookIcon]
</script>

<template>
  <section aria-labelledby="approach-heading">
    <h2 id="approach-heading" class="question">How do you want to add photos?</h2>
    <p v-if="current" class="hint">Switching keeps your items and any photos you’ve added.</p>

    <ul class="options">
      <li v-for="option in OPTIONS" :key="option.approach">
        <button class="option" type="button" @click="$emit('choose', option.approach)">
          <span :class="['picture', option.approach]" aria-hidden="true">
            <span v-for="(icon, index) in PICTURED" :key="index" class="pictured">
              <component :is="icon" :size="30" />
            </span>
          </span>
          <span class="option-text">
            <span class="option-title">
              {{ PHOTO_APPROACH_LABELS[option.approach] }}
              <span v-if="current === option.approach" class="current">Current choice</span>
            </span>
            <span class="hint">{{ option.description }}</span>
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.question {
  margin: 0;
  font-size: 1.125rem;
  line-height: 1.3;
}

.options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(18rem, 100%), 1fr));
  gap: 1rem;
  margin: 0.875rem 0 0;
  padding: 0;
  list-style: none;
}

.option {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 0.375rem;
  font: inherit;
  color: var(--color-ink);
  text-align: left;
  cursor: pointer;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-container);
  transition: border-color var(--transition);
}

.option:hover {
  border-color: var(--color-ink);
}

.option:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}

.picture {
  display: flex;
  gap: 0.625rem;
  align-items: center;
  justify-content: center;
  height: 11rem;
  background: var(--color-card-butter);
  border-radius: var(--radius-tile);
}

.picture.individual {
  background: var(--color-card-sky);
}

.pictured {
  display: grid;
  place-items: center;
  width: 4rem;
  height: 5rem;
  background: var(--color-surface);
  border: 2px solid var(--color-black);
  border-radius: var(--radius-control);
}

/* One frame around all items, instead of a frame each. */
.group .pictured {
  margin-inline: -0.3125rem;
  border-inline-width: 0;
  border-radius: 0;
}

.group .pictured:first-child {
  border-inline-start-width: 2px;
  border-radius: var(--radius-control) 0 0 var(--radius-control);
}

.group .pictured:last-child {
  border-inline-end-width: 2px;
  border-radius: 0 var(--radius-control) var(--radius-control) 0;
}

.option-text {
  padding: 0.875rem 0.75rem 0.75rem;
}

.option-title {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.5rem;
  align-items: center;
  margin-bottom: 0.125rem;
  font-size: 1.125rem;
  font-weight: 700;
}

.current {
  padding: 0.125rem 0.625rem;
  font-size: 0.8125rem;
  font-weight: 600;
  background: var(--color-accent);
  border-radius: var(--radius-pill);
}

@media (width < 48rem) {
  .picture {
    height: 8rem;
  }
}
</style>
