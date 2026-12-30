import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '@/supabase'

export const DISPLAY_NAME_MAX_LENGTH = 50

function database() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

export async function fetchDisplayName(userId: string): Promise<string | null> {
  const { data, error } = await database()
    .from('profiles')
    .select('display_name')
    .eq('user_id', userId)
    .maybeSingle<{ display_name: string }>()
  if (error) throw error
  return data?.display_name ?? null
}

export async function createProfile(db: SupabaseClient, displayName: string) {
  const { error } = await db.from('profiles').insert({ display_name: displayName })
  if (error?.code === '23505') return false
  if (error) throw error
  return true
}
