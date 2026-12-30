import { shallowRef } from 'vue'
import { defineStore } from 'pinia'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/supabase'

export const useAuthStore = defineStore('auth', () => {
  // Only for the UI; the database enforces access. The session and its tokens stay with
  // Supabase Auth.
  const currentUser = shallowRef<User>()

  const sessionRestored = new Promise<void>((resolve) => {
    if (!supabase) {
      resolve()
      return
    }
    supabase.auth.onAuthStateChange((event, next) => {
      currentUser.value = next?.user
      if (event === 'INITIAL_SESSION') resolve()
    })
  })

  return { currentUser, sessionRestored }
})
