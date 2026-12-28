<script setup lang="ts" generic="T extends string">
const props = defineProps<{
  tabs: { id: T; label: string }[]
  label: string
  // The panel must have the id `${name}-panel` and be labelled by `${name}-tab-${selected}`.
  name: string
}>()

const selected = defineModel<T>({ required: true })

function onKeydown(event: KeyboardEvent, index: number) {
  const last = props.tabs.length - 1
  const target = {
    ArrowRight: index === last ? 0 : index + 1,
    ArrowLeft: index === 0 ? last : index - 1,
    Home: 0,
    End: last,
  }[event.key]
  const tab = target === undefined ? undefined : props.tabs[target]
  if (!tab) return
  event.preventDefault()
  selected.value = tab.id
  document.getElementById(`${props.name}-tab-${tab.id}`)?.focus()
}
</script>

<template>
  <div class="tabs" role="tablist" :aria-label="label">
    <button
      v-for="(tab, index) in tabs"
      :id="`${name}-tab-${tab.id}`"
      :key="tab.id"
      class="tab"
      type="button"
      role="tab"
      :aria-selected="tab.id === selected"
      :aria-controls="`${name}-panel`"
      :tabindex="tab.id === selected ? 0 : -1"
      @click="selected = tab.id"
      @keydown="onKeydown($event, index)"
    >
      {{ tab.label }}
    </button>
  </div>
</template>

<style scoped>
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  margin-bottom: 1rem;
}

.tab {
  min-height: var(--control-size);
  padding: 0.25rem 1rem;
  font: inherit;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--color-ink);
  cursor: pointer;
  background: var(--color-surface);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-control);
  transition:
    background-color var(--transition),
    border-color var(--transition),
    scale var(--transition);
}

.tab[aria-selected='true'] {
  background: var(--color-accent);
  border-color: var(--color-accent);
}

@media (hover: hover) {
  .tab:not([aria-selected='true']):hover {
    background: var(--color-accent-light);
    border-color: var(--color-accent-light);
    scale: var(--hover-scale);
  }
}

.tab:active {
  scale: var(--press-scale);
}

/* All tabs on one line on small phones. */
@media (width < 28rem) {
  .tabs {
    flex-wrap: nowrap;
  }

  .tab {
    flex: 1 1 auto;
    padding-inline: 0.5rem;
    font-size: 0.875rem;
    line-height: 1.2;
  }
}
</style>
