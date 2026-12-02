import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

// Every VITE_ variable ends up in the public bundle, and a secret key bypasses Row Level Security.
// This only stops the app from using one: a secret key put here must also be rotated.
if (publishableKey?.startsWith('sb_secret_')) {
  throw new Error(
    'VITE_SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the publishable key and rotate the secret key.',
  )
}

// The app's only Supabase client. Undefined until the project is configured, so Explore and the
// local posting draft keep working without it.
export const supabase = url && publishableKey ? createClient(url, publishableKey) : undefined
