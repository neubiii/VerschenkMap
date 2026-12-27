<script setup lang="ts">
import { computed } from 'vue'
import { CheckIcon } from '@lucide/vue'
import type { PostingStep } from './postingStore'

const props = defineProps<{
  step: PostingStep
}>()

const STEPS: { step: PostingStep; label: string }[] = [
  { step: 'choose', label: 'Photos' },
  { step: 'edit', label: 'Items' },
  { step: 'location', label: 'Pickup' },
  { step: 'review', label: 'Review' },
]

// Once published, every step is done.
const currentIndex = computed(() => {
  const index = STEPS.findIndex(({ step }) => step === props.step)
  return index === -1 ? STEPS.length : index
})
</script>

<template>
  <ol class="steps" aria-label="Steps">
    <li
      v-for="({ step: name, label }, index) in STEPS"
      :key="name"
      :class="['step', { done: index < currentIndex, current: index === currentIndex }]"
      :aria-current="index === currentIndex ? 'step' : undefined"
    >
      <span class="step-mark">
        <CheckIcon v-if="index < currentIndex" :size="16" :stroke-width="3" aria-hidden="true" />
        <template v-else>{{ index + 1 }}</template>
      </span>
      <span class="step-label">
        {{ label }}
        <span v-if="index < currentIndex" class="visually-hidden">(done)</span>
      </span>
    </li>
  </ol>
</template>

<style scoped>
.steps {
  display: flex;
  margin: 0 0 1.5rem;
  padding: 0;
  list-style: none;
}

.step {
  position: relative;
  display: grid;
  flex: 1;
  gap: 0.375rem;
  justify-items: center;
  font-size: 0.875rem;
  color: var(--color-muted);
}

/* The line from the previous step: dashed until this step is reached. */
.step + .step::before {
  position: absolute;
  top: 1rem;
  right: calc(50% + 1.375rem);
  left: calc(-50% + 1.375rem);
  content: '';
  border-top: 2px dashed #a3a3a3;
}

.step.done::before,
.step.current::before {
  border-top-color: var(--color-black);
  border-top-style: solid;
}

.step-mark {
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  font-weight: 700;
  line-height: 1;
  background: var(--color-surface);
  border: 2px solid #a3a3a3;
  border-radius: 50%;
  transition:
    color var(--transition),
    background-color var(--transition),
    border-color var(--transition);
}

.done .step-mark {
  color: var(--color-accent);
  background: var(--color-black);
  border-color: var(--color-black);
}

.current .step-mark {
  color: var(--color-ink);
  background: var(--color-accent);
  border-color: var(--color-black);
}

.done,
.current {
  color: var(--color-ink);
}

.current .step-label {
  font-weight: 700;
}
</style>
