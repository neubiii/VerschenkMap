<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  ref,
  useId,
  useTemplateRef,
  watch,
  type InputHTMLAttributes,
} from 'vue'
import type { LatLngLiteral } from 'leaflet'
import { isGeocodingAvailable, suggestAddresses, type AddressMatch } from './geocoding'
import { ADDRESS_MAX_LENGTH } from './postingDraft'

const address = defineModel<string>({ required: true })

const props = defineProps<{
  // Whether a map beside the field can place the pin too, as when posting. Without one, as when
  // editing a published posting, only a chosen suggestion moves the pin.
  hasMap: boolean
  // Feedback about the pin's address, shown while there's nothing about suggestions.
  status?: string
  // Where to rank suggestions. A function, because the map moves outside Vue's reactivity.
  near?: () => LatLngLiteral | undefined
  // While saving: the text can't change and no suggestion can be chosen.
  readonly?: boolean
}>()

const emit = defineEmits<{
  // The donor typed, so the text is now their own.
  edit: []
  choose: [match: AddressMatch]
}>()

defineSlots<{
  // Another way to fill the address, right below the field.
  action?: () => unknown
}>()

const MIN_QUERY_LENGTH = 3
// Suggestions wait for a pause in typing, so a word costs one request, not one per letter.
const SUGGEST_DELAY_MS = 300

type Search =
  | { status: 'idle' }
  | { status: 'loading' | 'failed'; query: string }
  | { status: 'done'; query: string; matches: AddressMatch[] }

const IDLE: Search = { status: 'idle' }

// Unique, since several cards' fields can be open on one page.
const id = useId()
const input = useTemplateRef<HTMLInputElement>('input')
const search = ref<Search>(IDLE)
const activeIndex = ref(-1)

let timer: ReturnType<typeof setTimeout> | undefined
let request: AbortController | undefined

// A search belongs to the text it was made for. Once the text changes, by typing or from the
// map, its results stop showing, so a suggestion for other text can't be chosen.
const current = computed(() => {
  const state = search.value
  return state.status !== 'idle' && state.query === address.value.trim() ? state : IDLE
})

const suggestions = computed(() => (current.value.status === 'done' ? current.value.matches : []))

const helpText = computed(() => {
  if (props.hasMap) return ''
  return isGeocodingAvailable
    ? 'Choose a suggestion to move the pickup pin to that address. Typing alone changes only the text, never the pin.'
    : 'Editing it changes only the text: the pickup pin stays where it is.'
})

// Without geocoding the field is a plain text input.
const comboboxAttributes = computed<InputHTMLAttributes>(() =>
  isGeocodingAvailable
    ? {
        role: 'combobox',
        'aria-autocomplete': 'list',
        'aria-controls': `${id}-suggestions`,
        'aria-expanded': suggestions.value.length > 0,
        'aria-activedescendant': suggestions.value[activeIndex.value]
          ? `${id}-suggestion-${activeIndex.value}`
          : undefined,
      }
    : {},
)

// Ends the sentences about failed or empty searches.
const withoutSuggestion = computed(() =>
  props.hasMap
    ? ', or click the spot on the map.'
    : '; without a suggestion, the pin stays where it is.',
)

const statusText = computed(() => {
  const state = current.value
  switch (state.status) {
    case 'loading':
      return 'Looking for matching addresses…'
    case 'failed':
      return `Suggestions couldn’t be loaded. Keep typing to try again${withoutSuggestion.value}`
    case 'done': {
      const count = state.matches.length
      if (count === 0) {
        return `No matching address found in Germany. Check the spelling${withoutSuggestion.value}`
      }
      const choose = props.hasMap
        ? 'to place the pin.'
        : 'to move the pin there when you save, or keep typing.'
      return `${count} ${count === 1 ? 'suggestion' : 'suggestions'}. Choose one ${choose}`
    }
    default:
      return props.status ?? ''
  }
})

function cancelSearch() {
  clearTimeout(timer)
  timer = undefined
  request?.abort()
  request = undefined
  if (search.value.status === 'loading') search.value = IDLE
}

function closeSuggestions() {
  cancelSearch()
  search.value = IDLE
  activeIndex.value = -1
}

async function loadSuggestions(query: string) {
  cancelSearch()
  const ownRequest = new AbortController()
  request = ownRequest
  search.value = { status: 'loading', query }
  activeIndex.value = -1
  try {
    const matches = await suggestAddresses(query, props.near?.(), ownRequest.signal)
    if (ownRequest !== request) return
    search.value = { status: 'done', query, matches }
  } catch {
    if (ownRequest !== request) return
    search.value = { status: 'failed', query }
  } finally {
    if (ownRequest === request) request = undefined
  }
}

// Typing only edits the text: the pin moves only when the donor chooses a suggestion.
function onInput() {
  emit('edit')
  activeIndex.value = -1
  if (!isGeocodingAvailable) return
  cancelSearch()
  const query = address.value.trim()
  const state = search.value
  // Only spacing changed, so the suggestions shown still match.
  if (state.status === 'done' && state.query === query) return
  if (query.length >= MIN_QUERY_LENGTH) {
    timer = setTimeout(() => loadSuggestions(query), SUGGEST_DELAY_MS)
  }
}

function choose(match: AddressMatch) {
  closeSuggestions()
  emit('choose', match)
}

// Combobox keys as in the ARIA Authoring Practices. Enter only chooses a highlighted suggestion,
// so an ambiguous address is never picked on the donor's behalf. While suggestions are shown or
// on their way, it does nothing else either, so it can't submit a surrounding form by accident.
function onKeydown(event: KeyboardEvent) {
  if (!isGeocodingAvailable || props.readonly) return
  const count = suggestions.value.length
  switch (event.key) {
    case 'ArrowDown': {
      event.preventDefault()
      const query = address.value.trim()
      const { status } = current.value
      if (count) activeIndex.value = (activeIndex.value + 1) % count
      else if ((status === 'idle' || status === 'failed') && query.length >= MIN_QUERY_LENGTH) {
        loadSuggestions(query)
      }
      break
    }
    case 'ArrowUp':
      if (!count) return
      event.preventDefault()
      activeIndex.value = activeIndex.value <= 0 ? count - 1 : activeIndex.value - 1
      break
    case 'Enter': {
      const match = suggestions.value[activeIndex.value]
      const searching = timer !== undefined || current.value.status === 'loading'
      if (!match && !count && !searching) return
      event.preventDefault()
      if (match) choose(match)
      break
    }
    case 'Escape':
      if (current.value.status === 'idle') return
      event.preventDefault()
      closeSuggestions()
      break
  }
}

// Once saving starts, nothing a search shows could be chosen any more, and no new one can start.
watch(
  () => props.readonly,
  (readonly) => {
    if (readonly) closeSuggestions()
  },
)

onBeforeUnmount(cancelSearch)

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <label class="field-label" :for="`${id}-input`">Pickup address</label>
  <p :id="`${id}-help`" class="hint">
    {{
      hasMap
        ? 'Optional and shown publicly.'
        : 'Optional, and everyone who sees your posting can read it.'
    }}
    {{ helpText }}
  </p>
  <!-- autocomplete off: the browser would offer the donor's saved home address, which then
    becomes public. -->
  <div :class="{ floating: hasMap }">
    <input
      :id="`${id}-input`"
      ref="input"
      v-model="address"
      v-bind="comboboxAttributes"
      class="field-input address"
      type="text"
      autocomplete="off"
      :placeholder="hasMap ? 'Enter pickup address' : undefined"
      :maxlength="ADDRESS_MAX_LENGTH"
      :readonly="readonly"
      :aria-describedby="`${id}-help ${id}-status`"
      @input="onInput"
      @keydown="onKeydown"
      @blur="closeSuggestions"
    />
    <!-- mousedown is prevented on the whole list, gaps included, so pressing it never blurs the
      field and closes the list before a click or tap can choose. -->
    <ul
      v-if="isGeocodingAvailable"
      v-show="suggestions.length"
      :id="`${id}-suggestions`"
      class="suggestions"
      role="listbox"
      aria-label="Address suggestions"
      @mousedown.prevent
    >
      <li
        v-for="(match, index) in suggestions"
        :id="`${id}-suggestion-${index}`"
        :key="`${match.address}|${match.location.lat},${match.location.lng}`"
        class="suggestion"
        role="option"
        :aria-selected="index === activeIndex"
        @click="choose(match)"
      >
        {{ match.address }}
        <span v-if="match.approximate" class="suggestion-note">Approximate</span>
      </li>
    </ul>
  </div>
  <slot name="action" />
  <p :id="`${id}-status`" class="hint address-status" role="status">{{ statusText }}</p>
  <!-- Required by Geoapify's free plan and OpenStreetMap's licence. New tab, because leaving
    the app discards a draft or an open form. -->
  <p v-if="isGeocodingAvailable" class="hint attribution">
    <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a>
    · ©
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener"
      >OpenStreetMap</a
    >
    contributors
  </p>
</template>

<style scoped>
.field-label {
  display: block;
}

.address {
  margin-top: 0.5rem;
}

.suggestions {
  margin: 0.25rem 0 0;
  padding: 0.25rem;
  list-style: none;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
}

/* Beside a map, the list covers what follows instead of pushing it down. */
.floating {
  position: relative;
}

.floating .suggestions {
  position: absolute;
  inset: 100% 0 auto;
  z-index: 2;
  box-shadow: 0 0.25rem 1rem rgb(0 0 0 / 0.16);
}

.suggestion {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.5rem;
  align-items: baseline;
  min-height: var(--control-size);
  padding: 0.5rem 0.75rem;
  cursor: pointer;
  border-radius: 0.375rem;
  overflow-wrap: anywhere;
}

.suggestion:hover,
.suggestion[aria-selected='true'] {
  background: var(--color-subtle);
}

/* Not colour alone: the highlighted option also gets an outline. */
.suggestion[aria-selected='true'] {
  outline: var(--focus-ring);
  outline-offset: -2px;
}

.suggestion-note {
  font-size: 0.875rem;
  color: var(--color-muted);
}

.address-status {
  margin-top: 0.25rem;
}

/* Room for a line, so feedback doesn’t move what follows. */
.floating ~ .address-status {
  min-height: 1lh;
}

.attribution {
  margin-top: 0.25rem;
  font-size: 0.75rem;
}

.attribution a {
  color: inherit;
}
</style>
