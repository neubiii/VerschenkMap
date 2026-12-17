import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (publishableKey?.startsWith('sb_secret_')) {
  throw new Error(
    'VITE_SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the publishable key and rotate the secret key.',
  )
}

export const supabase = url && publishableKey ? createClient(url, publishableKey) : undefined

// The account's current access token, refreshed by the app's session when needed. Throws, so the
// request isn't sent, while no one or another account is signed in.
async function accessTokenOf(userId: string) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data } = await supabase.auth.getSession()
  if (data.session?.user.id !== userId) throw new Error('Not signed in with this account.')
  return data.session.access_token
}

let account: { userId: string; client: SupabaseClient } | undefined

// For requests that must be sent as one particular account, whoever is signed in meanwhile, so
// another tab signing out or switching accounts can't make them run as someone else. Such a client
// has no sign-in of its own.
export function accountClient(userId: string) {
  if (!url || !publishableKey) throw new Error('Supabase is not configured.')
  if (account?.userId !== userId) {
    account = {
      userId,
      client: createClient(url, publishableKey, { accessToken: () => accessTokenOf(userId) }),
    }
  }
  return account.client
}
