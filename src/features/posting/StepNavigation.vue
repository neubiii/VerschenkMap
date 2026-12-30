<script setup lang="ts">
import { computed } from 'vue'
import { ArrowLeftIcon } from '@lucide/vue'
import { DRAFT_STEPS, type DraftStep } from './postingDraft'

const BACK_TARGETS: Partial<Record<DraftStep, string>> = {
  choose: 'to photos',
  edit: 'to items',
  location: 'to pickup',
}

const props = defineProps<{
  step: DraftStep
  openFrom?: number
  locked: boolean
}>()

const emit = defineEmits<{ open: [step: DraftStep] }>()

const previous = computed(() => {
  const index = DRAFT_STEPS.indexOf(props.step) - 1
  return index >= (props.openFrom ?? 0) ? DRAFT_STEPS[index] : undefined
})
</script>

<template>
  <div class="step-navigation">
    <button
      v-if="previous"
      class="button"
      type="button"
      :aria-disabled="locked"
      @click="locked || emit('open', previous)"
    >
      <ArrowLeftIcon :size="18" aria-hidden="true" />
      Back<span class="visually-hidden">{{ ` ${BACK_TARGETS[previous]}` }}</span>
    </button>
    <slot></slot>
  </div>
</template>

<style scoped>
.step-navigation {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  margin-bottom: 1rem;
}

.step-navigation :slotted(.button) {
  margin-inline-start: auto;
}

.button[aria-disabled='true'] {
  cursor: not-allowed;
}
</style>
