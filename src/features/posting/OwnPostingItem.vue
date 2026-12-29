<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { HeartIcon, PackageCheckIcon, UndoIcon } from '@lucide/vue'
import { trackChange } from '@/accountChanges'
import {
  dismissCollectionReport,
  displayStatus,
  markItemTaken,
  type OwnPostingItem,
} from './ownPostings'

const props = defineProps<{
  // The account the item belongs to, which every change is sent as.
  userId: string
  item: OwnPostingItem
  // Another change to the same posting is being saved.
  locked: boolean
}>()

const emit = defineEmits<{
  saving: [active: boolean]
  taken: []
  dismissed: []
  unconfirmed: []
}>()

const STATUS_LABELS = {
  available: 'Available',
  reported: 'Reported collected',
  taken: 'Taken',
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })

const itemTitle = useTemplateRef<HTMLHeadingElement>('itemTitle')
const markButton = useTemplateRef<HTMLButtonElement>('markButton')
const keepButton = useTemplateRef<HTMLButtonElement>('keepButton')
const dismissButton = useTemplateRef<HTMLButtonElement>('dismissButton')
const keepReportButton = useTemplateRef<HTMLButtonElement>('keepReportButton')
const confirmingTaken = ref(false)
const marking = ref(false)
const confirmingDismissal = ref(false)
const dismissing = ref(false)

const fieldId = (field: string) => `item-${props.item.id}-${field}`

const status = computed(() => displayStatus(props.item))
const confirming = computed(() => confirmingTaken.value || confirmingDismissal.value)

// A newer read can show that an open question no longer applies.
watch([status, () => props.item.report?.id], ([current]) => {
  confirmingDismissal.value = false
  if (current === 'taken') confirmingTaken.value = false
})

async function askToMarkTaken() {
  confirmingTaken.value = true
  await nextTick()
  keepButton.value?.focus()
}

async function keepAvailable() {
  if (marking.value) return
  confirmingTaken.value = false
  await nextTick()
  markButton.value?.focus()
}

// The status is shown as taken only once the database confirms it. A taken item is read-only, so
// its buttons are gone then and focus moves to its title.
async function markTaken() {
  if (marking.value || props.locked) return
  marking.value = true
  emit('saving', true)
  const confirmed = await trackChange(
    props.userId,
    'postings',
    markItemTaken(props.userId, props.item.id),
  )
  marking.value = false
  emit('saving', false)
  if (!confirmed) {
    emit('unconfirmed')
    return
  }
  confirmingTaken.value = false
  emit('taken')
  await nextTick()
  itemTitle.value?.focus()
}

async function askToDismiss() {
  confirmingDismissal.value = true
  await nextTick()
  keepReportButton.value?.focus()
}

async function keepReport() {
  if (dismissing.value) return
  confirmingDismissal.value = false
  await nextTick()
  dismissButton.value?.focus()
}

// As with marking taken, the item is shown as available again only once the database confirms it.
async function dismissReport() {
  const report = props.item.report
  if (!report || dismissing.value || props.locked) return
  dismissing.value = true
  emit('saving', true)
  const confirmed = await trackChange(
    props.userId,
    'postings',
    dismissCollectionReport(props.userId, report.id),
  )
  dismissing.value = false
  emit('saving', false)
  if (!confirmed) {
    emit('unconfirmed')
    return
  }
  confirmingDismissal.value = false
  emit('dismissed')
  await nextTick()
  itemTitle.value?.focus()
}
</script>

<template>
  <li class="item">
    <img
      v-if="item.photoUrl"
      class="item-photo"
      :src="item.photoUrl"
      :alt="`Your photo of ${item.title}`"
      loading="lazy"
      decoding="async"
    />

    <div class="item-body">
      <div class="item-text">
        <h4 ref="itemTitle" class="item-title" tabindex="-1">{{ item.title }}</h4>
        <p class="item-status">
          <span :class="['status-mark', status]"></span>
          {{ STATUS_LABELS[status] }}
        </p>
        <p v-if="item.description" class="item-description">{{ item.description }}</p>
        <p v-if="item.report?.sendThanks" class="thanks">
          <HeartIcon :size="16" fill="currentColor" aria-hidden="true" />
          The finder sent you a thank-you.
        </p>
      </div>

      <div v-if="status === 'available' && !confirming" class="item-actions">
        <button ref="markButton" class="button" type="button" @click="askToMarkTaken">
          <PackageCheckIcon :size="16" aria-hidden="true" />
          Mark as taken<span class="visually-hidden"> {{ item.title }}</span>
        </button>
      </div>

      <div v-if="status === 'reported' && item.report" class="report">
        <p>
          A finder reported collecting this on {{ dateFormat.format(item.report.reportedAt) }}, so
          it’s hidden from the map. If it’s gone, mark it as taken. If it’s still there, dismiss the
          report.
        </p>
        <div v-if="!confirming" class="form-actions">
          <button
            ref="markButton"
            class="button button-primary"
            type="button"
            @click="askToMarkTaken"
          >
            <PackageCheckIcon :size="16" aria-hidden="true" />
            Mark as taken<span class="visually-hidden"> {{ item.title }}</span>
          </button>
          <button ref="dismissButton" class="button" type="button" @click="askToDismiss">
            <UndoIcon :size="16" aria-hidden="true" />
            Dismiss report<span class="visually-hidden"> on {{ item.title }}</span>
          </button>
        </div>
      </div>

      <div
        v-if="confirmingTaken"
        class="confirmation"
        role="group"
        :aria-labelledby="fieldId('taken-question')"
      >
        <p :id="fieldId('taken-question')" class="question">
          Mark “{{ item.title }}” as taken? Finders no longer see it on the map. This can’t be
          undone.
        </p>
        <p v-if="locked && !marking" class="hint">
          Another change to this posting is being saved. You can mark this item when it’s done.
        </p>
        <div class="form-actions">
          <button
            class="button button-primary"
            type="button"
            :aria-disabled="marking || locked"
            @click="markTaken"
          >
            {{ marking ? 'Marking…' : 'Mark as taken' }}
          </button>
          <button
            ref="keepButton"
            class="button"
            type="button"
            :aria-disabled="marking"
            @click="keepAvailable"
          >
            {{ status === 'reported' ? 'Not now' : 'Keep available' }}
          </button>
        </div>
      </div>
      <div
        v-else-if="confirmingDismissal"
        class="confirmation"
        role="group"
        :aria-labelledby="fieldId('dismiss-question')"
      >
        <p :id="fieldId('dismiss-question')" class="question">
          Dismiss the report on “{{ item.title }}”? Do this only if it’s still there: it appears on
          the map again, and this finder can’t report it again.
        </p>
        <p v-if="locked && !dismissing" class="hint">
          Another change to this posting is being saved. You can dismiss the report when it’s done.
        </p>
        <div class="form-actions">
          <button
            class="button button-primary"
            type="button"
            :aria-disabled="dismissing || locked"
            @click="dismissReport"
          >
            {{ dismissing ? 'Dismissing…' : 'Dismiss report' }}
          </button>
          <button
            ref="keepReportButton"
            class="button"
            type="button"
            :aria-disabled="dismissing"
            @click="keepReport"
          >
            Keep report
          </button>
        </div>
      </div>
    </div>
  </li>
</template>

<style scoped>
.item {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  padding: 1rem 0;
}

.item + .item {
  border-top: 1px solid var(--color-line);
}

.item-photo {
  flex-shrink: 0;
  width: 5rem;
  height: 5rem;
  object-fit: cover;
  background: var(--color-subtle);
  border-radius: var(--radius-control);
}

/* The actions sit beside the text while both fit, and below it otherwise. */
.item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0.75rem 1rem;
}

.item-text {
  flex: 1 1 14rem;
  min-width: 0;
}

.item-title {
  margin: 0;
  font-size: 1.0625rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

/* Focus is moved here programmatically; it is not a control, so it needs no focus ring. */
.item-title:focus {
  outline: none;
}

.item-status {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin: 0.125rem 0 0;
  font-size: 0.875rem;
  color: var(--color-muted);
}

/* Keeps the line breaks the poster typed. */
.item-description {
  max-width: 40rem;
  margin: 0.375rem 0 0;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.thanks {
  display: inline-flex;
  gap: 0.5rem;
  align-items: center;
  margin: 0.625rem 0 0;
  padding: 0.375rem 0.875rem;
  font-size: 0.875rem;
  font-weight: 600;
  background: var(--color-card-rose);
  border-radius: var(--radius-pill);
}

.thanks svg {
  flex-shrink: 0;
}

.item-actions,
.form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.form-actions {
  margin-top: 0.75rem;
}

.item-actions .button,
.report .button,
.confirmation .button {
  padding-inline: 1rem;
  font-size: 0.875rem;
}

.report,
.confirmation {
  flex-basis: 100%;
  padding: 0.875rem 1rem 1rem;
  border-radius: var(--radius-control);
}

.report {
  font-size: 0.9375rem;
  background: var(--color-accent-soft);
  border: 1px solid var(--color-accent);
}

.report p {
  max-width: 40rem;
  margin: 0;
}

.confirmation {
  background: var(--color-subtle);
}

.question {
  max-width: 40rem;
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

@media (width < 48rem) {
  .item {
    gap: 0.75rem;
  }

  .item-photo {
    width: 4rem;
    height: 4rem;
  }

  .item-actions {
    gap: 0.375rem;
  }

  .item-actions .button {
    padding-inline: 0.625rem;
  }
}
</style>
