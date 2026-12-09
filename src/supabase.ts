import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (publishableKey?.startsWith('sb_secret_')) {
  throw new Error(
    'VITE_SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the publishable key and rotate the secret key.',
  )
}

export const supabase = url && publishableKey ? createClient(url, publishableKey) : undefined

// For requests that must be sent as one particular account, whoever is signed in meanwhile: each
// request carries the token `accessToken` returns, and isn't sent if it throws. Such a client has no
// sign-in of its own.
export function createTokenClient(accessToken: () => Promise<string>) {
  if (!url || !publishableKey) throw new Error('Supabase is not configured.')
  return createClient(url, publishableKey, { accessToken })
}
