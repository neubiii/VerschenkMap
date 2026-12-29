<script setup lang="ts">
import { DESCRIPTION_MAX_LENGTH, TITLE_MAX_LENGTH } from './postingDraft'

defineProps<{
  // The title field's id, which the step uses to focus it.
  titleId: string
  titleInvalid: boolean
}>()

const title = defineModel<string>('title', { required: true })
const description = defineModel<string>('description', { required: true })
</script>

<template>
  <div class="card-fields">
    <label class="field-label" :for="titleId">Title</label>
    <input
      :id="titleId"
      v-model="title"
      class="field-input"
      type="text"
      autocomplete="off"
      :maxlength="TITLE_MAX_LENGTH"
      :aria-invalid="titleInvalid"
      :aria-describedby="titleInvalid ? `${titleId}-error` : undefined"
    />
    <p v-if="titleInvalid" :id="`${titleId}-error`" class="field-error">
      Enter a title for this item.
    </p>

    <label class="field-label" :for="`${titleId}-description`">
      Description <span class="optional">(optional)</span>
    </label>
    <textarea
      :id="`${titleId}-description`"
      v-model="description"
      class="field-input"
      rows="3"
      :maxlength="DESCRIPTION_MAX_LENGTH"
    ></textarea>
  </div>
</template>

<style scoped>
.card-fields {
  display: grid;
  padding: 0.25rem 0.375rem 0.375rem;
}
</style>
