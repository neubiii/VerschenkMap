<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  file: File
  alt: string
}>()

const url = ref<string>()

// An object URL keeps its file in memory until revoked. Tying it to this preview releases it when
// the file is replaced and when the preview unmounts, including on a step change or item removal.
watch(
  () => props.file,
  (file, _previous, onCleanup) => {
    const objectUrl = URL.createObjectURL(file)
    url.value = objectUrl
    onCleanup(() => URL.revokeObjectURL(objectUrl))
  },
  { immediate: true },
)
</script>

<template>
  <img class="photo-preview" :src="url" :alt="alt" />
</template>

<style scoped>
.photo-preview {
  display: block;
  width: 100%;
  max-height: 18rem;
  object-fit: contain;
  background: var(--color-subtle);
  border-radius: var(--radius-control);
}
</style>
