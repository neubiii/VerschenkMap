import { shallowRef } from 'vue'
import { defineStore } from 'pinia'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/supabase'

export const useAuthStore = defineStore('auth', () => {
  // The account signed in in this browser, as Supabase stored it locally. Only for deciding what
  // the UI shows: what an account may read or change is enforced by the database. Only the user is
  // kept, never the session, so access tokens stay with Supabase Auth.
  const currentUser = shallowRef<User>()

  // Supabase restores a stored session asynchronously, refreshing it first if it has expired, and
  // then reports it as INITIAL_SESSION. Route guards wait for this, so a returning user isn't sent
  // to sign in before their session is known.
  const sessionRestored = new Promise<void>((resolve) => {
    if (!supabase) {
      resolve()
      return
    }
    // The store lives as long as the app, so this is its only subscription and is never ended. It
    // also receives sign-ins and sign-outs from other tabs, token refreshes and expired sessions.
    supabase.auth.onAuthStateChange((event, next) => {
      currentUser.value = next?.user
      if (event === 'INITIAL_SESSION') resolve()
    })
  })

  return { currentUser, sessionRestored }
})
