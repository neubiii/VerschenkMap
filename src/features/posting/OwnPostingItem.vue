<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { HeartIcon, PackageCheckIcon, PencilIcon, UndoIcon } from '@lucide/vue'
import {
  dismissCollectionReport,
  markItemTaken,
  saveItem,
  type OwnPostingItem,
} from './ownPostings'
import { DESCRIPTION_MAX_LENGTH, TITLE_MAX_LENGTH } from './postingDraft'

const props = defineProps<{
  // The account the item belongs to, which every change is sent as.
  userId: string
  item: OwnPostingItem
  // Another change to the same posting is being saved.
  locked: boolean
}>()

const emit = defineEmits<{
  saving: [active: boolean]
  saved: [changes: Pick<OwnPostingItem, 'title' | 'description'>]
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
const editButton = useTemplateRef<HTMLButtonElement>('editButton')
const titleInput = useTemplateRef<HTMLInputElement>('titleInput')
const markButton = useTemplateRef<HTMLButtonElement>('markButton')
const keepButton = useTemplateRef<HTMLButtonElement>('keepButton')
const dismissButton = useTemplateRef<HTMLButtonElement>('dismissButton')
const keepReportButton = useTemplateRef<HTMLButtonElement>('keepReportButton')
const confirmingTaken = ref(false)
const marking = ref(false)
const confirmingDismissal = ref(false)
const dismissing = ref(false)
const editing = ref(false)
const saving = ref(false)
const title = ref('')
const description = ref('')
const titleMissing = ref(false)
const saveError = ref('')

const fieldId = (field: string) => `item-${props.item.id}-${field}`

// A taken item keeps its report, so "taken" wins.
const status = computed(() => {
  if (props.item.status === 'taken') return 'taken'
  return props.item.report ? 'reported' : 'available'
})

async function startEditing() {
  title.value = props.item.title
  description.value = props.item.description ?? ''
  titleMissing.value = false
  saveError.value = ''
  editing.value = true
  await nextTick()
  titleInput.value?.focus()
}

async function stopEditing() {
  editing.value = false
  await nextTick()
  editButton.value?.focus()
}

async function save() {
  if (saving.value || props.locked) return
  saveError.value = ''
  titleMissing.value = !title.value.trim()
  if (titleMissing.value) {
    titleInput.value?.focus()
    return
  }
  saving.value = true
  emit('saving', true)
  const result = await saveItem(props.userId, props.item.id, {
    title: title.value,
    description: description.value,
  })
  saving.value = false
  emit('saving', false)
  if (result.status === 'unconfirmed') {
    emit('unconfirmed')
    return
  }
  if (result.status === 'failed') {
    saveError.value = result.message
    return
  }
  emit('saved', result.value)
  void stopEditing()
}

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
  const confirmed = await markItemTaken(props.userId, props.item.id)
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
  const confirmed = await dismissCollectionReport(props.userId, report.id)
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

    <form v-if="editing" class="item-form" @submit.prevent="save">
      <label class="field-label" :for="fieldId('title')">Title</label>
      <input
        :id="fieldId('title')"
        ref="titleInput"
        v-model="title"
        class="field-input"
        type="text"
        autocomplete="off"
        :maxlength="TITLE_MAX_LENGTH"
        :readonly="saving"
        :aria-invalid="titleMissing"
        :aria-describedby="titleMissing ? fieldId('title-error') : undefined"
      />
      <p v-if="titleMissing" :id="fieldId('title-error')" class="field-error">
        Enter a title for this item.
      </p>

      <label class="field-label" :for="fieldId('description')">
        Description <span class="optional">(optional)</span>
      </label>
      <textarea
        :id="fieldId('description')"
        v-model="description"
        class="field-input"
        rows="3"
        :maxlength="DESCRIPTION_MAX_LENGTH"
        :readonly="saving"
      ></textarea>

      <p v-if="saveError" class="field-error" role="alert">{{ saveError }}</p>
      <p v-if="locked && !saving" class="hint">
        Another change to this posting is being saved. Save this one when it’s done.
      </p>

      <div class="form-actions">
        <!-- aria-disabled rather than disabled, so the button keeps focus while the request runs. -->
        <button class="button button-primary" type="submit" :aria-disabled="saving || locked">
          {{ saving ? 'Saving…' : 'Save item' }}
        </button>
        <button
          class="button"
          type="button"
          :aria-disabled="saving"
          @click="saving || stopEditing()"
        >
          Cancel
        </button>
      </div>
    </form>

    <div v-else class="item-text">
      <h4 ref="itemTitle" class="item-title" tabindex="-1">{{ item.title }}</h4>
      <p v-if="item.description" class="item-description">{{ item.description }}</p>
      <p :class="['item-status', status]">{{ STATUS_LABELS[status] }}</p>
      <p v-if="status === 'reported' && item.report" class="item-note">
        A finder reported collecting it on {{ dateFormat.format(item.report.reportedAt) }}, so it’s
        hidden from the map. If it’s gone, mark it as taken. If it’s still there, dismiss the
        report.
      </p>
      <p v-if="item.report?.sendThanks" class="item-note thanks">
        <HeartIcon :size="16" aria-hidden="true" />
        The finder sent you a thank-you.
      </p>

      <div
        v-if="confirmingTaken"
        class="taken-confirmation"
        role="group"
        :aria-labelledby="fieldId('taken-question')"
      >
        <p :id="fieldId('taken-question')" class="taken-question">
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
        class="taken-confirmation"
        role="group"
        :aria-labelledby="fieldId('dismiss-question')"
      >
        <p :id="fieldId('dismiss-question')" class="taken-question">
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
      <!-- Taken items are a read-only record, so only available items have actions. -->
      <div v-else-if="item.status === 'available'" class="item-actions">
        <button ref="editButton" class="button" type="button" @click="startEditing">
          <PencilIcon :size="16" aria-hidden="true" />
          Edit<span class="visually-hidden"> {{ item.title }}</span>
        </button>
        <button ref="markButton" class="button" type="button" @click="askToMarkTaken">
          <PackageCheckIcon :size="16" aria-hidden="true" />
          Mark as taken<span class="visually-hidden"> {{ item.title }}</span>
        </button>
        <button
          v-if="status === 'reported'"
          ref="dismissButton"
          class="button"
          type="button"
          @click="askToDismiss"
        >
          <UndoIcon :size="16" aria-hidden="true" />
          Dismiss report<span class="visually-hidden"> on {{ item.title }}</span>
        </button>
      </div>
    </div>
  </li>
</template>

<style scoped>
.item {
  display: flex;
  gap: 0.875rem;
  align-items: flex-start;
}

.item + .item {
  padding-top: 0.75rem;
  border-top: 1px solid var(--color-line);
}

.item-photo {
  flex-shrink: 0;
  width: 6rem;
  height: 6rem;
  object-fit: cover;
  background: var(--color-sidebar);
  border-radius: 0.5rem;
}

.item-text,
.item-form {
  flex: 1;
  min-width: 0;
}

.item-form {
  display: grid;
}

.item-form .field-label:first-child {
  margin-top: 0;
}

.item-title {
  margin: 0;
  font-size: 1rem;
  overflow-wrap: anywhere;
}

/* Focus is moved here programmatically; it is not a control, so it needs no focus ring. */
.item-title:focus {
  outline: none;
}

/* Keeps the line breaks the poster typed. */
.item-description {
  margin: 0.125rem 0 0;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.item-status {
  display: inline-block;
  margin: 0.375rem 0 0;
  padding: 0 0.5rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-marker-item);
  border: 1px solid currentcolor;
  border-radius: 999px;
}

.item-status.reported {
  color: var(--color-ink);
  background: var(--color-accent);
  border-color: var(--color-accent);
}

.item-status.taken {
  color: var(--color-muted);
}

.item-note {
  margin: 0.375rem 0 0;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.thanks {
  display: flex;
  gap: 0.375rem;
  align-items: center;
  color: var(--color-ink);
}

.thanks svg {
  flex-shrink: 0;
  color: var(--color-marker-item);
}

.item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.item-actions .button {
  font-size: 0.875rem;
}

.taken-confirmation {
  margin-top: 0.5rem;
  padding: 0.75rem;
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
}

.taken-question {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.taken-confirmation .form-actions {
  margin-top: 0.5rem;
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.75rem;
}

.button[aria-disabled='true'] {
  cursor: progress;
}

@media (width < 48rem) {
  .item-photo {
    width: 4.5rem;
    height: 4.5rem;
  }
}
</style>
