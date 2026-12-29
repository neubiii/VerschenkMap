<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { SproutIcon, SquarePlusIcon, UserRoundIcon } from '@lucide/vue'
import type { OwnPosting } from '@/features/posting/ownPostings'
import { useAuthStore } from './authStore'
import LogOutButton from './LogOutButton.vue'
import { fetchDisplayName } from './profile'

const props = defineProps<{
  // Undefined until they are loaded.
  postings?: OwnPosting[]
  // More than `postings` when the API doesn't return all of them.
  postingTotal?: number
  postingsFailed: boolean
  // Undefined until it is loaded.
  collectedCount?: number
  collectedFailed: boolean
}>()

const { currentUser } = storeToRefs(useAuthStore())

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })

type NameState =
  { status: 'loading' } | { status: 'failed' } | { status: 'loaded'; name: string | null }

const displayName = ref<NameState>({ status: 'loading' })

watch(
  () => currentUser.value?.id,
  async (userId) => {
    displayName.value = { status: 'loading' }
    if (!userId) return
    const loaded = await fetchDisplayName(userId).then(
      (name): NameState => ({ status: 'loaded', name }),
      (): NameState => ({ status: 'failed' }),
    )
    if (currentUser.value?.id === userId) displayName.value = loaded
  },
  { immediate: true },
)

const nameText = computed(() => {
  const state = displayName.value
  if (state.status === 'loading') return 'Loading…'
  if (state.status === 'failed') return 'Couldn’t be loaded'
  return state.name ?? 'Not chosen yet'
})

const items = computed(() => (props.postings ?? []).flatMap((posting) => posting.items))
const takenCount = computed(() => items.value.filter((item) => item.status === 'taken').length)

const story = computed(() => {
  const taken = takenCount.value
  if (taken) {
    return {
      title: `${taken} ${taken === 1 ? 'thing' : 'things'} you gave away found a new home`,
      text: 'Every item that is used again is one that isn’t thrown away. Thank you for passing things on.',
    }
  }
  if (items.value.length) {
    return {
      title: 'Your items are waiting for a second life',
      text: 'Once someone has picked one up, mark it as taken and it counts here.',
    }
  }
  return {
    title: 'Give something a second life',
    text: 'What you no longer need may be just what someone nearby is looking for.',
  }
})
</script>

<template>
  <div v-if="currentUser" class="overview">
    <section class="panel account" aria-labelledby="account-heading">
      <span class="account-icon"><UserRoundIcon :size="28" aria-hidden="true" /></span>
      <h2 id="account-heading" class="visually-hidden">Account</h2>
      <dl class="account-facts">
        <div>
          <dt>Display name</dt>
          <dd class="account-name">{{ nameText }}</dd>
        </div>
        <div>
          <dt>Email address</dt>
          <dd>{{ currentUser.email }}</dd>
        </div>
        <div>
          <dt>Account created</dt>
          <dd>{{ dateFormat.format(new Date(currentUser.created_at)) }}</dd>
        </div>
      </dl>
      <p class="hint">
        Your email address is never shown to other people. You choose for each posting whether
        viewers see your name.
      </p>
      <LogOutButton class="log-out" />
    </section>

    <section class="contribution" aria-labelledby="contribution-heading">
      <h2 id="contribution-heading" class="visually-hidden">Your contribution</h2>
      <p v-if="postingsFailed" class="unavailable" role="alert">
        Your postings couldn’t be loaded, so they can’t be counted here. Try again under Posted
        items.
      </p>
      <p v-else-if="!postings" role="status">Loading your postings…</p>
      <template v-else>
        <div class="story appear">
          <span class="story-icon"><SproutIcon :size="26" aria-hidden="true" /></span>
          <p class="story-title">{{ story.title }}</p>
          <p class="story-text">{{ story.text }}</p>
        </div>
        <dl class="counts">
          <div>
            <dd>{{ postingTotal }}</dd>
            <dt>{{ postingTotal === 1 ? 'posting' : 'postings' }}</dt>
          </div>
          <div>
            <dd>{{ takenCount }}</dd>
            <dt>{{ takenCount === 1 ? 'item' : 'items' }} given away</dt>
          </div>
          <div>
            <dd>{{ collectedCount ?? (collectedFailed ? '–' : '…') }}</dd>
            <dt>{{ collectedCount === 1 ? 'item' : 'items' }} collected</dt>
          </div>
        </dl>
        <p class="counts-note">
          {{
            collectedFailed
              ? 'Your collected items couldn’t be loaded. Try again under Taken items.'
              : 'Collected items are your own reports. Withdrawn postings and dismissed reports aren’t counted.'
          }}
          <template v-if="postings.length < (postingTotal ?? 0)">
            Items given away are counted in your newest {{ postings.length }} postings only.
          </template>
        </p>
        <RouterLink class="button post" :to="{ name: 'post' }">
          <SquarePlusIcon :size="18" aria-hidden="true" />
          Post free items
        </RouterLink>
      </template>
    </section>
  </div>
</template>

<style scoped>
.overview {
  display: grid;
  gap: 1rem;
}

.account,
.contribution {
  display: grid;
  gap: 1rem;
  align-content: start;
  justify-items: start;
  padding: 1.5rem;
  border-radius: var(--radius-container);
}

.account-icon,
.story-icon {
  display: grid;
  place-items: center;
  width: 3.5rem;
  height: 3.5rem;
  background: var(--color-accent);
  border-radius: 50%;
}

.account-facts {
  display: grid;
  gap: 0.875rem;
  min-width: 0;
  margin: 0;
}

.account-facts dt {
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.account-facts dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.account-facts .account-name {
  font-size: 1.5rem;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.02em;
}

/* From 48rem up it is in the sidebar. */
.log-out {
  margin-left: -0.625rem;
}

.contribution {
  gap: 1.25rem;
  color: var(--color-surface);
  background: var(--color-black);
}

.contribution > p,
.story p {
  margin: 0;
}

.story {
  display: grid;
  gap: 0.75rem;
}

.story-icon {
  color: var(--color-ink);
}

.story .story-title {
  max-width: 20ch;
  margin-top: 0.25rem;
  font-size: clamp(1.625rem, 1.25rem + 1.6vw, 2.375rem);
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.03em;
  color: var(--color-accent-soft);
  text-wrap: balance;
}

.story-text {
  max-width: 48ch;
}

.counts {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 2.5rem;
  margin: 0;
}

.counts dd {
  margin: 0;
  font-size: 1.75rem;
  font-weight: 700;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.counts dt {
  font-size: 0.875rem;
}

.counts div {
  display: grid;
}

.contribution .counts-note {
  max-width: 48ch;
  margin-top: -0.5rem;
  font-size: 0.875rem;
}

.contribution .post {
  --hover-color: var(--color-ink);
  --hover-background: var(--color-accent-hover);

  background: var(--color-accent-light);
  border-color: var(--color-accent-light);
}

.contribution :focus-visible {
  outline-color: var(--color-surface);
}

@media (width >= 48rem) {
  .log-out {
    display: none;
  }
}

@media (width >= 64rem) {
  .overview {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  }
}

@media (width < 48rem) {
  .account,
  .contribution {
    padding: 1.25rem;
  }
}
</style>
