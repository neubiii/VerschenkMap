<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute } from 'vue-router'
import type { LatLngLiteral } from 'leaflet'
import { LogInIcon, SendIcon } from '@lucide/vue'
import { useAuthStore } from '@/features/auth/authStore'
import { supabase } from '@/supabase'
import type { DraftItem, PhotoApproach } from './postingDraft'
import PostingReview from './PostingReview.vue'
import type { PublishState } from './publishing'

const props = defineProps<{
  approach: PhotoApproach
  items: DraftItem[]
  groupPhoto?: File
  pickupLocation: LatLngLiteral
  pickupAddress: string
  showIdentity: boolean
  publishState: PublishState
}>()

const emit = defineEmits<{
  edit: []
  editLocation: []
  back: []
  // With a name only when the account has no profile yet.
  publish: [newDisplayName?: string]
  retry: []
  stopTrying: []
}>()

const route = useRoute()
const { currentUser } = storeToRefs(useAuthStore())

const busy = computed(() => props.publishState.status === 'busy')
const pending = computed(() => props.publishState.status === 'pending')
// A pending attempt is retried with the draft as it was sent, so edits would be lost.
const locked = computed(() => busy.value || pending.value)

const hasPhotos = computed(() =>
  props.approach === 'group' ? !!props.groupPhoto : props.items.some((item) => item.photo),
)

function publish(submit: () => void) {
  if (busy.value) return
  if (pending.value) emit('retry')
  else submit()
}
</script>

<template>
  <PostingReview
    :approach="approach"
    :items="items"
    :group-photo="groupPhoto"
    :pickup-location="pickupLocation"
    :pickup-address="pickupAddress"
    :show-identity="showIdentity"
    :busy="busy"
    :locked="locked"
    submit-verb="publish"
    @edit="emit('edit')"
    @edit-location="emit('editLocation')"
    @back="emit('back')"
    @submit="emit('publish', $event)"
  >
    <template #action="{ submit, nameReady }">
      <p v-if="!supabase" class="hint">
        Publishing isn’t available: this copy of VerschenkMap isn’t connected to a Supabase project.
      </p>
      <RouterLink
        v-else-if="!currentUser"
        class="button button-primary"
        :to="{ name: 'sign-in', query: { redirect: route.path } }"
      >
        <LogInIcon :size="18" aria-hidden="true" />
        Sign in to publish
      </RouterLink>
      <!-- One button for publishing and trying again, so it keeps focus when its action changes.
      aria-disabled rather than disabled, for the same reason while a request runs. -->
      <button
        v-else
        class="button button-primary"
        type="button"
        :aria-disabled="busy || (!pending && !nameReady)"
        @click="publish(submit)"
      >
        <SendIcon :size="18" aria-hidden="true" />
        {{ busy ? 'Publishing…' : pending ? 'Try again' : 'Publish' }}
      </button>
    </template>

    <p v-if="supabase && !currentUser" class="hint">
      Publishing needs an account. Your draft and photos stay here while you sign in or create one.
    </p>
    <p v-if="supabase && hasPhotos && !locked" class="hint">
      Anyone can see the photos you publish. They’re uploaded just before your posting is confirmed,
      so they can stay online even if publishing fails. Embedded details, such as where a photo was
      taken, are removed first.
    </p>
    <p class="publish-status" role="status">
      {{ publishState.status === 'busy' ? publishState.progress : '' }}
    </p>
    <p v-if="publishState.status === 'failed'" class="field-error" role="alert">
      {{ publishState.message }}
    </p>
    <div v-else-if="publishState.status === 'pending'" class="panel pending">
      <p class="field-error" role="alert">{{ publishState.message }}</p>
      <p class="hint">
        It isn’t known whether your posting was published. Trying again sends the same posting,
        which is never published twice, so the draft can’t be edited meanwhile.
      </p>
      <p class="hint">
        You can stop trying and edit the draft instead. What was already sent can’t be called back:
        if it reached the server, your posting may be published, and publishing the draft again
        could post it twice.
      </p>
      <button class="button stop-trying" type="button" @click="emit('stopTrying')">
        Stop trying and edit
      </button>
    </div>
  </PostingReview>
</template>

<style scoped>
.pending {
  display: grid;
  gap: 0.5rem;
}

.pending > p {
  margin: 0;
}

.stop-trying {
  justify-self: start;
}

.publish-status {
  margin: 0;
  font-weight: 600;
}

.button[aria-disabled='true'] {
  cursor: not-allowed;
}

.step-actions .hint {
  flex: 1 1 16rem;
}
</style>
