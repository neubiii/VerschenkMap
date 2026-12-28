<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'
import { ArmchairIcon, ArrowRightIcon, BookIcon, LampIcon } from '@lucide/vue'
import { PHOTO_APPROACH_LABELS, type PhotoApproach } from './postingDraft'

const emit = defineEmits<{ next: [] }>()

const approach = defineModel<PhotoApproach>()

const OPTIONS = [
  { value: 'group', description: 'Everything in one photo. AI can suggest the items.' },
  { value: 'individual', description: 'Each item gets its own photo.' },
] as const

const PICTURED = [LampIcon, ArmchairIcon, BookIcon]

const triedNext = ref(false)
const form = useTemplateRef<HTMLFormElement>('form')

function next() {
  triedNext.value = true
  if (approach.value) emit('next')
  else form.value?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus()
}
</script>

<template>
  <form ref="form" class="approach-form" novalidate @submit.prevent="next">
    <fieldset class="approach">
      <legend class="question">How do you want to add photos?</legend>
      <p class="hint">Photos are optional. Switching later keeps everything you’ve added.</p>

      <div class="options">
        <label v-for="option in OPTIONS" :key="option.value" class="option">
          <span :class="['picture', option.value]" aria-hidden="true">
            <span v-for="(icon, index) in PICTURED" :key="index" class="pictured">
              <component :is="icon" :size="20" />
            </span>
          </span>
          <span class="option-text">
            <span class="option-title">{{ PHOTO_APPROACH_LABELS[option.value] }}</span>
            <span class="hint">{{ option.description }}</span>
          </span>
          <input v-model="approach" type="radio" name="photo-approach" :value="option.value" />
        </label>
      </div>
    </fieldset>

    <p v-if="triedNext && !approach" class="field-error" role="alert">
      Choose how you want to add photos.
    </p>

    <div class="step-actions">
      <button class="button button-primary next" type="submit">
        Next: items
        <ArrowRightIcon :size="18" aria-hidden="true" />
      </button>
    </div>
  </form>
</template>

<style scoped>
.approach-form {
  display: grid;
  gap: 1rem;
}

.next {
  margin-left: auto;
}

.approach {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.question {
  padding: 0;
  font-size: 1.125rem;
  font-weight: 700;
  line-height: 1.3;
}

.options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(22rem, 100%), 1fr));
  gap: 1rem;
  margin-top: 0.875rem;
}

.option {
  display: flex;
  gap: 0.875rem;
  align-items: center;
  padding: 0.375rem 1rem 0.375rem 0.375rem;
  cursor: pointer;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-container);
  transition:
    background-color var(--transition),
    border-color var(--transition);
}

.option:hover,
.option:has(:checked) {
  border-color: var(--color-ink);
}

.option:has(:checked) {
  background: var(--color-accent-soft);
}

.option:has(:focus-visible) {
  outline: var(--focus-ring);
  outline-offset: 2px;
}

.option input {
  flex-shrink: 0;
  width: 1.125rem;
  height: 1.125rem;
  margin: 0;
  outline: none;
  accent-color: var(--color-ink);
}

.picture {
  display: flex;
  flex-shrink: 0;
  gap: 0.375rem;
  align-items: center;
  justify-content: center;
  width: 9.5rem;
  height: 6rem;
  background: var(--color-card-butter);
  border-radius: var(--radius-tile);
}

.picture.individual {
  background: var(--color-card-sky);
}

.pictured {
  display: grid;
  place-items: center;
  width: 2.375rem;
  height: 3rem;
  background: var(--color-surface);
  border: 1px solid var(--color-black);
  border-radius: var(--radius-control);
}

/* One frame around all items, instead of a frame each. */
.group .pictured {
  margin-inline: -0.1875rem;
  border-inline-width: 0;
  border-radius: 0;
}

.group .pictured:first-child {
  border-inline-start-width: 1px;
  border-radius: var(--radius-control) 0 0 var(--radius-control);
}

.group .pictured:last-child {
  border-inline-end-width: 1px;
  border-radius: 0 var(--radius-control) var(--radius-control) 0;
}

.option-text {
  flex: 1;
  min-width: 0;
}

.option-title {
  display: block;
  font-size: 1.0625rem;
  font-weight: 700;
  line-height: 1.3;
}

@media (width < 30rem) {
  .picture {
    width: 6rem;
    height: 5rem;
  }

  .pictured {
    width: 1.625rem;
    height: 2.25rem;
  }

  .pictured svg {
    width: 1rem;
  }

  .individual.picture {
    gap: 0.1875rem;
  }
}
</style>
