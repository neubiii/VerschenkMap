<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  photo?: File | string
  alt: string
}>()

const url = ref<string>()
const failedUrl = ref<string>()

watch(
  () => props.photo,
  (photo, _previous, onCleanup) => {
    if (!(photo instanceof File)) {
      url.value = photo
      return
    }
    const objectUrl = URL.createObjectURL(photo)
    url.value = objectUrl
    onCleanup(() => URL.revokeObjectURL(objectUrl))
  },
  { immediate: true },
)
</script>

<template>
  <img
    v-if="photo && url !== failedUrl"
    :key="url"
    class="photo-preview"
    :src="url"
    :alt="alt"
    loading="lazy"
    decoding="async"
    @error="failedUrl = url"
  />
  <p v-else class="no-photo">
    <span v-if="photo"
      >Photo can’t be shown<span class="visually-hidden">: {{ alt }}</span></span
    >
    <template v-else>No photo</template>
  </p>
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

.no-photo {
  display: grid;
  place-items: center;
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.3;
  color: var(--color-muted);
  text-align: center;
  background: var(--color-subtle);
}
</style>
