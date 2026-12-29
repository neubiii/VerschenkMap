<script setup lang="ts" generic="T extends string">
const props = defineProps<{
  // A badge shows a count and says what it counts to assistive tech.
  tabs: { id: T; label: string; badge?: { count: number; description: string } }[]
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
      <template v-if="tab.badge">
        <span class="badge" aria-hidden="true">{{ tab.badge.count }}</span>
        <span class="visually-hidden">({{ tab.badge.description }})</span>
      </template>
    </button>
  </div>
</template>

<style scoped>
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

.tab {
  min-height: var(--control-size);
  padding: 0.25rem 1rem;
  font: inherit;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--color-muted);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--radius-control);
  transition:
    color var(--transition),
    background-color var(--transition),
    scale var(--transition);
}

.tab[aria-selected='true'] {
  color: var(--color-ink);
  background: var(--color-accent-light);
}

@media (hover: hover) {
  .tab:not([aria-selected='true']):hover {
    color: var(--color-ink);
    background: var(--color-accent-soft);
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
