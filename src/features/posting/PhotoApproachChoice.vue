<script setup lang="ts">
import { ImageIcon, ListIcon } from '@lucide/vue'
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
    icon: ImageIcon,
    description: 'Take or choose one photo that shows all your objects, then describe each one.',
  },
  {
    approach: 'individual',
    icon: ListIcon,
    description:
      'Describe each object on its own, with its own photo if you like. Also the way to post without a photo.',
  },
] as const
</script>

<template>
  <section class="panel" aria-labelledby="approach-heading">
    <h2 id="approach-heading" class="panel-title">How do you want to add photos?</h2>
    <p v-if="current" class="hint">Switching keeps your items and any photos you’ve added.</p>

    <ul class="options">
      <li v-for="option in OPTIONS" :key="option.approach">
        <button class="option" type="button" @click="$emit('choose', option.approach)">
          <component :is="option.icon" class="option-icon" :size="24" aria-hidden="true" />
          <span>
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
.options {
  display: grid;
  gap: 0.75rem;
  margin: 0.75rem 0 0;
  padding: 0;
  list-style: none;
}

.option {
  display: flex;
  gap: 0.875rem;
  align-items: flex-start;
  width: 100%;
  padding: 0.875rem 1rem;
  font: inherit;
  color: var(--color-ink);
  text-align: left;
  cursor: pointer;
  background: var(--color-sidebar);
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
}

.option:hover {
  border-color: var(--color-ink);
}

.option:focus-visible {
  outline: 2px solid var(--color-ink);
  outline-offset: 2px;
}

.option-icon {
  flex-shrink: 0;
  margin-top: 0.125rem;
}

.option-title {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  font-weight: 700;
}

.current {
  padding: 0 0.375rem;
  font-size: 0.75rem;
  font-weight: 600;
  background: var(--color-accent);
  border-radius: 0.25rem;
}
</style>
