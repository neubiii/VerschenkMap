<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BookmarkCheckIcon, BookmarkIcon } from '@lucide/vue'
import { saveMessage, type SaveChange, type SaveState } from './savedPostings'

const props = defineProps<{
  state: SaveState
  // Possibly sent from details closed since; its outcome is shown here too.
  pending?: SaveChange
}>()

const emit = defineEmits<{ change: [save: boolean] }>()

const outcome = ref('')

const message = computed(() => {
  if (props.pending) return props.pending.save ? 'Saving…' : 'Removing from your Saved items…'
  if (outcome.value) return outcome.value
  if (props.state === 'loading') return 'Checking whether you saved this posting…'
  if (props.state === 'unknown')
    return 'Couldn’t check whether you saved this posting. Saving it again is safe.'
  return ''
})

const busy = computed(() => !!props.pending || props.state === 'loading')

watch(
  () => props.pending,
  async (pending) => {
    if (pending) outcome.value = saveMessage(await pending.outcome, pending.save)
  },
  { immediate: true },
)

function change() {
  if (!busy.value) emit('change', props.state !== 'saved')
}
</script>

<!-- The label carries the saved state and a hidden part names what a click does, so the button isn't
  also marked pressed. -->
<template>
  <button
    class="button button-secondary"
    type="button"
    :aria-disabled="busy || undefined"
    @click="change"
  >
    <template v-if="state === 'saved'">
      <BookmarkCheckIcon :size="18" aria-hidden="true" />
      Posting saved<span class="visually-hidden">, remove from Saved items</span>
    </template>
    <template v-else>
      <BookmarkIcon :size="18" aria-hidden="true" />
      Save posting
    </template>
  </button>
  <p class="save-status" role="status">{{ message }}</p>
</template>

<style scoped>
/* On its own line below the actions. */
.save-status {
  flex-basis: 100%;
  order: 1;
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.save-status:empty {
  display: none;
}
</style>
