<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'

defineProps<{ label: string }>()

const emit = defineEmits<{ close: [] }>()

const dialog = useTemplateRef<HTMLDialogElement>('dialog')

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog"
    class="dialog"
    :aria-label="label"
    @close="emit('close')"
    @click.self="emit('close')"
  >
    <slot />
  </dialog>
</template>

<style scoped>
.dialog {
  width: min(54rem, calc(100% - 2rem));
  max-width: none;
  max-height: calc(100dvh - 2rem);
  padding: 0;
  overflow: hidden;
  color: var(--color-ink);
  background: var(--color-surface);
  border: 0;
  border-radius: var(--radius-container);
  box-shadow: 0 1rem 3rem rgb(0 0 0 / 0.3);
  animation: dialog-in var(--transition);
}

.dialog[open] {
  display: flex;
}

.dialog::backdrop {
  background: rgb(0 0 0 / 0.6);
  animation: backdrop-in var(--transition);
}

@keyframes dialog-in {
  from {
    opacity: 0;
    transform: translateY(1rem);
  }
}

@keyframes backdrop-in {
  from {
    opacity: 0;
  }
}

/* Phones in landscape. */
@media (height < 30rem) {
  .dialog {
    max-height: calc(100dvh - 1rem);
  }
}

/* A sheet at the bottom edge, within reach of the thumb. */
@media (width < 48rem) {
  .dialog {
    width: 100%;
    max-height: calc(100dvh - 2.5rem);
    margin: auto 0 0;
    border-radius: var(--radius-container) var(--radius-container) 0 0;
  }
}
</style>
