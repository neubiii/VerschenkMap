import { fileURLToPath, URL } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'

import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import { AI_MAX_REQUEST_BYTES, POST as analyzeItems } from './api/analyze-items.ts'
import { checkClientEnv } from './clientEnv.ts'

// The variables api/analyze-items.ts reads. Loaded into this Node process only; Vite exposes
// only VITE_ variables to the browser, and only through import.meta.env.
const ANALYZE_ITEMS_ENV = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_TOKEN',
]

function sendError(res: ServerResponse, status: number, error: string) {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error }))
}

// Stops collecting at the limit; the rest is drained unread so the answer can still be sent.
async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length
      if (size > AI_MAX_REQUEST_BYTES) break
      chunks.push(chunk)
    }
  } catch {
    return 'unreadable'
  }
  if (size > AI_MAX_REQUEST_BYTES) {
    req.resume()
    return 'too_large'
  }
  return Buffer.concat(chunks)
}

// Serves the Vercel function locally during `npm run dev`.
function analyzeItemsDevApi(): Plugin {
  return {
    name: 'analyze-items-dev-api',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '')
      for (const key of ANALYZE_ITEMS_ENV) {
        if (env[key] !== undefined) process.env[key] ??= env[key]
      }
      server.middlewares.use('/api/analyze-items', async (req, res, next) => {
        if (req.method !== 'POST') {
          res.writeHead(405, { Allow: 'POST' }).end()
          return
        }
        const body = await readBody(req)
        if (body === 'too_large') return sendError(res, 413, 'image_too_large')
        if (body === 'unreadable') return sendError(res, 400, 'unreadable_request')
        const headers = new Headers()
        for (const [name, value] of Object.entries(req.headers)) {
          if (typeof value === 'string') headers.set(name, value)
        }
        const disconnected = new AbortController()
        res.on('close', () => disconnected.abort())
        try {
          const response = await analyzeItems(
            new Request('http://localhost/api/analyze-items', {
              method: 'POST',
              headers,
              body,
              signal: disconnected.signal,
            }),
          )
          res.writeHead(response.status, Object.fromEntries(response.headers))
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (error) {
          next(error)
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    checkClientEnv(),
    vue(),
    vueDevTools(),
    analyzeItemsDevApi(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
