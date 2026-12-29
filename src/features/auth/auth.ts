import type { InjectionKey } from 'vue'
import { isAuthApiError, isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'
import { supabase } from '@/supabase'

export const PASSWORD_MIN_LENGTH = 8

// Lets a page with unsaved changes ask before its Log out button signs out.
export const confirmLogOutKey: InjectionKey<() => boolean> = Symbol('confirmLogOut')

function auth() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase.auth
}

export async function signIn(email: string, password: string) {
  const { error } = await auth().signInWithPassword({ email, password })
  if (error) throw error
}

// `emailRedirectTo` is where the confirmation link returns to; Supabase only allows it when it is
// listed in the project's redirect URLs, and otherwise falls back to the Site URL.
export async function signUp(email: string, password: string, emailRedirectTo: string) {
  const { data, error } = await auth().signUp({ email, password, options: { emailRedirectTo } })
  if (error) throw error
  // With email confirmation on, the account is created without a session. Supabase answers the same
  // way for an email that already has an account, so the app never learns which emails are taken.
  return data.session ? 'signed-in' : 'confirm-email'
}

export async function signOut() {
  // Only this browser: the account stays signed in on the user's other devices.
  const { error } = await auth().signOut({ scope: 'local' })
  if (error) throw error
}

export function authErrorMessage(error: unknown) {
  if (isAuthApiError(error)) {
    switch (error.code) {
      case 'invalid_credentials':
        return 'The email or password is incorrect.'
      case 'email_not_confirmed':
        return 'Confirm your email address first, using the link we sent you.'
      case 'user_already_exists':
      case 'email_exists':
        return 'An account with this email already exists. Sign in instead.'
      case 'email_address_invalid':
        return 'This email address can’t be used. Try a different one.'
      case 'signup_disabled':
      case 'email_provider_disabled':
        return 'New accounts can’t be created at the moment.'
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return 'Too many attempts. Wait a few minutes, then try again.'
    }
  }
  if (isAuthRetryableFetchError(error)) {
    return 'The server couldn’t be reached. Check your connection and try again.'
  }
  // Supabase's own messages are written for users, such as which password rules weren't met.
  if (isAuthError(error)) return error.message
  return 'Something went wrong. Please try again.'
}
