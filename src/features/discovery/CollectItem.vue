<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { PackageCheckIcon } from '@lucide/vue'
import type { ListingItem } from './listing'

const props = defineProps<{
  item: ListingItem
  // A report sent already: still unanswered, or answered without showing what happened.
  sent?: { status: 'sending' | 'unconfirmed'; sendThanks: boolean }
}>()

const emit = defineEmits<{
  send: [sendThanks: boolean]
  cancel: []
}>()

const confirming = ref(false)
const chosenThanks = ref(false)
const openButton = useTemplateRef<HTMLButtonElement>('openButton')
const thanksInput = useTemplateRef<HTMLInputElement>('thanksInput')

const sending = computed(() => props.sent?.status === 'sending')
// A retry repeats the choice the first attempt sent.
const sendThanks = computed({
  get: () => props.sent?.sendThanks ?? chosenThanks.value,
  set: (value) => (chosenThanks.value = value),
})

async function open() {
  confirming.value = true
  await nextTick()
  thanksInput.value?.focus()
}

async function cancel() {
  if (sending.value) return
  confirming.value = false
  emit('cancel')
  await nextTick()
  openButton.value?.focus()
}

function send() {
  if (!sending.value) emit('send', sendThanks.value)
}
</script>

<template>
  <div
    v-if="confirming || sent"
    class="confirm"
    role="group"
    :aria-labelledby="`collect-${item.id}`"
  >
    <p :id="`collect-${item.id}`" class="question">
      Report that you collected “{{ item.title }}”? It will be removed from the map for everyone.
    </p>
    <label class="thanks">
      <input ref="thanksInput" v-model="sendThanks" type="checkbox" :disabled="!!sent" />
      Send the giver a thank-you
    </label>
    <div class="confirm-actions">
      <button
        class="button button-primary"
        type="button"
        :aria-disabled="sending || undefined"
        @click="send"
      >
        {{ sent?.status === 'unconfirmed' ? 'Try again' : 'Report as collected' }}
      </button>
      <button class="button" type="button" :aria-disabled="sending || undefined" @click="cancel">
        Cancel
      </button>
    </div>
  </div>
  <button v-else ref="openButton" class="button open" type="button" @click="open">
    <PackageCheckIcon :size="18" aria-hidden="true" />
    I collected this
    <span class="visually-hidden">: {{ item.title }}</span>
  </button>
</template>

<style scoped>
.confirm {
  display: grid;
  gap: 0.375rem;
  padding: 0.875rem;
  background: var(--color-subtle);
  border-radius: var(--radius-control);
}

.question {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

/* As tall as the buttons, so it is as easy to tap. */
.thanks {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  min-height: var(--control-size);
  cursor: pointer;
}

.thanks input {
  width: 1.125rem;
  height: 1.125rem;
  margin: 0;
  accent-color: var(--color-black);
}

.confirm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.open {
  align-self: flex-start;
  border-color: var(--color-ink);
}
</style>
