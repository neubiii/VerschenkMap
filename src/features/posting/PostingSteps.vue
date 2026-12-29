<script setup lang="ts">
import { computed } from 'vue'
import { CheckIcon } from '@lucide/vue'
import { DRAFT_STEPS, type DraftStep, type PostingStep } from './postingDraft'

const STEP_LABELS: Record<DraftStep, string> = {
  choose: 'Photos',
  edit: 'Items',
  location: 'Pickup',
  review: 'Review',
}

const props = defineProps<{
  step: PostingStep
  // The index of the last step that can be opened directly.
  openUpTo: number
  // The index of the first one, when earlier steps can't be opened.
  openFrom?: number
  locked: boolean
}>()

const emit = defineEmits<{
  open: [step: DraftStep]
}>()

const steps = computed(() => {
  const published = props.step === 'published'
  return DRAFT_STEPS.map((name, index) => {
    const current = name === props.step
    return {
      name,
      current,
      done: published || (!current && index < props.openUpTo),
      canOpen:
        !published &&
        !props.locked &&
        !current &&
        index >= (props.openFrom ?? 0) &&
        index <= props.openUpTo,
    }
  })
})
</script>

<template>
  <ol class="steps" aria-label="Steps">
    <li
      v-for="({ name, current, done, canOpen }, index) in steps"
      :key="name"
      :class="['step', { done, current }]"
      :aria-current="current ? 'step' : undefined"
    >
      <component
        :is="canOpen ? 'button' : 'span'"
        class="step-content"
        :type="canOpen ? 'button' : undefined"
        @click="canOpen && emit('open', name)"
      >
        <span class="step-mark">
          <CheckIcon v-if="done" :size="16" :stroke-width="3" aria-hidden="true" />
          <template v-else>{{ index + 1 }}</template>
        </span>
        <span class="step-label">
          {{ STEP_LABELS[name] }}
          <span v-if="done" class="visually-hidden">(done)</span>
        </span>
      </component>
    </li>
  </ol>
</template>

<style scoped>
.steps {
  --mark-size: 2rem;

  display: flex;
  margin: 0;
  padding: 0;
  list-style: none;
}

.step {
  position: relative;
  display: grid;
  flex: 1;
  justify-items: center;
  color: var(--color-muted);
}

.step-content {
  display: grid;
  gap: 0.375rem;
  justify-items: center;
  padding: 0 0.5rem;
  font: inherit;
  font-size: 0.875rem;
  color: inherit;
  background: none;
  border: 0;
  border-radius: var(--radius-control);
  transition: scale var(--transition);
}

button.step-content {
  cursor: pointer;
}

@media (hover: hover) {
  button.step-content:hover {
    scale: var(--hover-scale);
  }

  button.step-content:hover .step-mark {
    color: var(--color-ink);
    background: var(--color-accent-light);
  }
}

button.step-content:active {
  scale: var(--press-scale);
}

/* The line from the previous step: dashed until this step is reached. */
.step + .step::before {
  position: absolute;
  top: calc(var(--mark-size) / 2);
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
  width: var(--mark-size);
  height: var(--mark-size);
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

@media (width < 48rem) or (height < 36rem) {
  .steps {
    --mark-size: 1.625rem;
  }

  .step-content {
    gap: 0.125rem;
    font-size: 0.8125rem;
  }
}
</style>
