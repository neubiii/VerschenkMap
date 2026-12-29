const MAX_ITEMS = 10
const TITLE_MAX_LENGTH = 80
const DESCRIPTION_MAX_LENGTH = 500

export const AI_MAX_REQUEST_BYTES = 4 * 1024 * 1024

const MODEL = '@cf/google/gemma-4-26b-a4b-it'
const AUTH_TIMEOUT_MS = 10_000
const BODY_TIMEOUT_MS = 30_000
const USAGE_TIMEOUT_MS = 10_000
const AI_TIMEOUT_MS = 30_000

const PROMPT = `This photo shows objects someone is giving away for free. List each distinct object a passer-by could take, at most ${MAX_ITEMS}. For each, give a short title of at most ${TITLE_MAX_LENGTH} characters and a brief description of what is visible, such as condition, colour and size, of at most ${DESCRIPTION_MAX_LENGTH} characters. Write in English. Don't guess brands or details that aren't visible. Respond with only a JSON object of the form {"items":[{"title":"...","description":"..."}]}. If there are no such objects, respond with {"items":[]}.`

type ErrorCode =
  | 'not_configured'
  | 'unauthorized'
  | 'auth_unavailable'
  | 'unreadable_request'
  | 'upload_timeout'
  | 'image_too_large'
  | 'unsupported_image_type'
  | 'account_quota_exhausted'
  | 'usage_unavailable'
  | 'ai_timeout'
  | 'ai_quota_exhausted'
  | 'ai_unavailable'
  | 'ai_malformed_response'
  | 'cancelled'

type ItemSuggestion = { title: string; description: string }

function fail(status: number, error: ErrorCode) {
  return Response.json({ error }, { status })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isTimeout(error: unknown) {
  return error instanceof Error && error.name === 'TimeoutError'
}

// For the log. Never the error itself: for a malformed credential, fetch's message repeats it.
function failureReason(error: unknown) {
  if (!(error instanceof Error)) return 'unknown'
  return isRecord(error.cause) && typeof error.cause.code === 'string'
    ? error.cause.code
    : error.name
}

// Each stage below throws once the browser has disconnected, so nothing further starts.
async function verifiedUser(
  supabaseUrl: string,
  publishableKey: string,
  token: string,
  cancelled: AbortSignal,
) {
  let response: Response
  try {
    response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.any([cancelled, AbortSignal.timeout(AUTH_TIMEOUT_MS)]),
    })
  } catch (error) {
    cancelled.throwIfAborted()
    console.error('analyze-items: Supabase Auth unreachable', failureReason(error))
    return 'unavailable'
  }
  if ([400, 401, 403].includes(response.status)) return 'unauthorized'
  const user: unknown = await response.json().catch(() => undefined)
  cancelled.throwIfAborted()
  if (!response.ok || !isRecord(user) || typeof user.id !== 'string') {
    console.error('analyze-items: Supabase Auth answered', response.status)
    return 'unavailable'
  }
  return { id: user.id }
}

// As the caller, so the database counts for auth.uid(). Only a confirmed count admits the analysis.
// Cancelling stops waiting for the count, but may not undo it.
async function consumeAnalysis(
  supabaseUrl: string,
  publishableKey: string,
  token: string,
  cancelled: AbortSignal,
) {
  let response: Response
  try {
    response = await fetch(`${supabaseUrl}/rest/v1/rpc/consume_ai_analysis`, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.any([cancelled, AbortSignal.timeout(USAGE_TIMEOUT_MS)]),
    })
  } catch (error) {
    cancelled.throwIfAborted()
    console.error('analyze-items: usage limit unreachable', failureReason(error))
    return 'unavailable'
  }
  const body: unknown = await response.json().catch(() => undefined)
  cancelled.throwIfAborted()
  const remaining = typeof body === 'number' && Number.isInteger(body) && body >= 0 && body <= 9
  if (response.ok && remaining) return 'admitted'
  if (isRecord(body) && body.code === '54000') return 'exhausted'
  console.error('analyze-items: usage limit answered', response.status, isRecord(body) && body.code)
  return 'unavailable'
}

// Stops reading at the limit, so an oversized upload is never buffered whole.
async function readImage(request: Request) {
  if (Number(request.headers.get('content-length')) > AI_MAX_REQUEST_BYTES) return 'too_large'
  const chunks: Uint8Array[] = []
  if (!request.body) return Buffer.concat(chunks)
  const reader = request.body.getReader()
  // Ends a read in progress as if the body were complete, hence the checks after the loop.
  const stop = () => void reader.cancel().catch(() => undefined)
  let timedOut = false
  const deadline = setTimeout(() => {
    timedOut = true
    stop()
  }, BODY_TIMEOUT_MS)
  const cancelled = request.signal
  cancelled.addEventListener('abort', stop)
  let size = 0
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength
      if (size > AI_MAX_REQUEST_BYTES) {
        stop()
        return 'too_large'
      }
      chunks.push(chunk.value)
    }
  } catch {
    cancelled.throwIfAborted()
    return 'unreadable'
  } finally {
    clearTimeout(deadline)
    cancelled.removeEventListener('abort', stop)
    reader.releaseLock()
  }
  cancelled.throwIfAborted()
  if (timedOut) return 'timeout'
  return Buffer.concat(chunks)
}

// Recognizes the format, whatever Content-Type was declared. It doesn't show that the image is
// intact or harmless; nothing here decodes it.
function imageType(bytes: Uint8Array) {
  const has = (signature: number[], offset = 0) =>
    signature.every((byte, index) => bytes[offset + index] === byte)
  if (has([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (has([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (has([0x52, 0x49, 0x46, 0x46]) && has([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
}

function unanswered(error: unknown, cancelled: AbortSignal) {
  cancelled.throwIfAborted()
  if (isTimeout(error)) return fail(504, 'ai_timeout')
  console.error('analyze-items: Workers AI unreachable', failureReason(error))
  return fail(503, 'ai_unavailable')
}

function providerErrorCodes(body: unknown) {
  if (!isRecord(body) || !Array.isArray(body.errors)) return []
  return body.errors.flatMap((error) => (isRecord(error) ? [Number(error.code)] : []))
}

// Only the answer's content is read, never any reasoning field.
function modelOutput(body: unknown): unknown {
  const choice = isRecord(body) && Array.isArray(body.choices) ? body.choices[0] : undefined
  const content = isRecord(choice) && isRecord(choice.message) ? choice.message.content : undefined
  if (typeof content !== 'string') return undefined
  try {
    return JSON.parse(content)
  } catch {
    return undefined
  }
}

// Lengths in code points, as the table checks count them.
function clip(text: string, maxLength: number) {
  return Array.from(text.trim()).slice(0, maxLength).join('').trim()
}

function toSuggestions(output: unknown): ItemSuggestion[] | undefined {
  if (!isRecord(output) || !Array.isArray(output.items)) return undefined
  return output.items
    .flatMap((item) => {
      if (!isRecord(item) || typeof item.title !== 'string') return []
      const title = clip(item.title, TITLE_MAX_LENGTH)
      if (!title) return []
      const description =
        typeof item.description === 'string' ? clip(item.description, DESCRIPTION_MAX_LENGTH) : ''
      return [{ title, description }]
    })
    .slice(0, MAX_ITEMS)
}

async function recognizeItems(
  accountId: string,
  apiToken: string,
  image: Buffer,
  type: string,
  cancelled: AbortSignal,
) {
  let response: Response
  try {
    response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: MODEL,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: PROMPT },
                {
                  type: 'image_url',
                  image_url: { url: `data:${type};base64,${image.toString('base64')}` },
                },
              ],
            },
          ],
          response_format: { type: 'json_object' },
          chat_template_kwargs: { enable_thinking: false },
          max_completion_tokens: 1500,
          stream: false,
        }),
        signal: AbortSignal.any([cancelled, AbortSignal.timeout(AI_TIMEOUT_MS)]),
      },
    )
  } catch (error) {
    return unanswered(error, cancelled)
  }

  let body: unknown
  try {
    body = await response.json()
  } catch (error) {
    // An answer that isn't JSON is judged by its status below.
    if (!(error instanceof SyntaxError)) return unanswered(error, cancelled)
  }

  if (!response.ok) {
    const codes = providerErrorCodes(body)
    console.error('analyze-items: Workers AI answered', response.status, codes)
    // 3036: the account's daily free allocation is used up.
    if (codes.includes(3036)) return fail(429, 'ai_quota_exhausted')
    if (response.status === 408) return fail(504, 'ai_timeout')
    return fail(503, 'ai_unavailable')
  }

  const items = toSuggestions(modelOutput(body))
  if (!items) {
    console.error('analyze-items: malformed model output')
    return fail(502, 'ai_malformed_response')
  }
  return Response.json({ items })
}

async function analyzeItems(request: Request) {
  const {
    VITE_SUPABASE_URL: supabaseUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: publishableKey,
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_API_TOKEN: apiToken,
  } = process.env
  if (!supabaseUrl || !publishableKey || !accountId || !apiToken) {
    console.error('analyze-items: missing environment variables')
    return fail(503, 'not_configured')
  }

  const token = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!token) return fail(401, 'unauthorized')
  const user = await verifiedUser(supabaseUrl, publishableKey, token, request.signal)
  if (user === 'unauthorized') return fail(401, 'unauthorized')
  if (user === 'unavailable') return fail(503, 'auth_unavailable')

  const image = await readImage(request)
  if (image === 'too_large') return fail(413, 'image_too_large')
  if (image === 'timeout') return fail(408, 'upload_timeout')
  if (image === 'unreadable') return fail(400, 'unreadable_request')
  const type = imageType(image)
  if (!type) return fail(415, 'unsupported_image_type')

  const usage = await consumeAnalysis(supabaseUrl, publishableKey, token, request.signal)
  if (usage === 'exhausted') return fail(429, 'account_quota_exhausted')
  if (usage === 'unavailable') return fail(503, 'usage_unavailable')

  return recognizeItems(accountId, apiToken, image, type, request.signal)
}

export async function POST(request: Request) {
  try {
    return await analyzeItems(request)
  } catch (error) {
    if (request.signal.aborted) return fail(499, 'cancelled')
    throw error
  }
}
