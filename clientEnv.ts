import { loadEnv, type Plugin } from 'vite'

const SERVER_ONLY = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN']
const PRIVILEGED_NAME = /CLOUDFLARE|SECRET|SERVICE_ROLE/i

// The role a legacy Supabase key, or any other Supabase token, grants.
function jwtRole(token: string) {
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(),
    )
    if (typeof payload !== 'object' || payload === null || !('role' in payload)) return undefined
    return payload.role
  } catch {
    return undefined
  }
}

function holdsPrivilegedKey(value: string) {
  if (value.includes('sb_secret_')) return true
  const tokens = value.match(/[\w-]+\.[\w-]+\.[\w-]+/g) ?? []
  return tokens.map(jwtRole).some((role) => role !== undefined && role !== 'anon')
}

function isProjectUrl(value: string) {
  if (!URL.canParse(value)) return false
  const { origin, protocol, hostname } = new URL(value)
  const local = ['localhost', '127.0.0.1'].includes(hostname)
  return origin === value && (protocol === 'https:' || (protocol === 'http:' && local))
}

function isPublishableKey(value: string) {
  return (
    /^sb_publishable_[\w-]+$/.test(value) ||
    (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value) && jwtRole(value) === 'anon')
  )
}

// Names variables but never repeats their values.
function findProblems(exposed: Record<string, unknown>, serverValues: string[]) {
  const problems: string[] = []
  for (const [name, value] of Object.entries(exposed)) {
    if (typeof value !== 'string' || !value) continue
    if (
      PRIVILEGED_NAME.test(name) ||
      holdsPrivilegedKey(value) ||
      serverValues.some((secret) => value.includes(secret))
    ) {
      problems.push(
        `${name} would put a privileged credential in the browser bundle. Remove it, and rotate the credential if it was ever built, deployed or shared.`,
      )
    }
  }
  if (problems.length) return problems

  const {
    VITE_SUPABASE_URL: url,
    VITE_SUPABASE_PUBLISHABLE_KEY: key,
    VITE_GEOAPIFY_API_KEY: geoapifyKey,
  } = exposed
  if (!url !== !key) {
    problems.push(
      'VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY belong together. Set both, or neither to run without Supabase.',
    )
  }
  if (url && !isProjectUrl(String(url))) {
    problems.push(
      'VITE_SUPABASE_URL must be only the project’s https address, such as https://<project-ref>.supabase.co, without a path or trailing slash.',
    )
  }
  if (key && !isPublishableKey(String(key))) {
    problems.push(
      'VITE_SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_…) or a legacy anon key.',
    )
  }
  if (geoapifyKey && !/^[\w-]+$/.test(String(geoapifyKey))) {
    problems.push('VITE_GEOAPIFY_API_KEY contains characters that an API key can’t have.')
  }
  return problems
}

// Runs before Vite serves or builds anything, since a check in the app would itself ship with the
// credential. Guards against configuration mistakes only; access is enforced by the database.
export function checkClientEnv(): Plugin {
  return {
    name: 'check-client-env',
    configResolved(config) {
      const env = loadEnv(config.mode, config.envDir, '')
      const serverValues = SERVER_ONLY.flatMap((name) => env[name] || [])
      const problems = findProblems(config.env, serverValues)
      if (problems.length) {
        throw new Error(`Invalid environment configuration:\n- ${problems.join('\n- ')}`)
      }
    },
  }
}
