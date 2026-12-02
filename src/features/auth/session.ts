import { computed, shallowRef } from 'vue'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/supabase'

const session = shallowRef<Session | null>(null)

// Supabase restores a stored session asynchronously, refreshing it first if it has expired, and then
// reports it as INITIAL_SESSION. Route guards wait for this, so a returning user isn't sent to sign
// in before their session is known.
export const sessionRestored = new Promise<void>((resolve) => {
  if (!supabase) {
    resolve()
    return
  }
  // Subscribed for the app's whole lifetime, so it is never unsubscribed. It also receives sign-ins
  // and sign-outs from other tabs, token refreshes and expired sessions.
  supabase.auth.onAuthStateChange((event, next) => {
    session.value = next
    if (event === 'INITIAL_SESSION') resolve()
  })
})

// The account signed in in this browser, as Supabase stored it locally. Only for deciding what the
// UI shows: what an account may read or change is enforced by the database.
export const currentUser = computed(() => session.value?.user)
