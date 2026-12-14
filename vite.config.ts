import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { handleAppState, handleMovies } from './api/movies.js'
import { handleWrapped } from './api/wrapped.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  process.env.NEON_DATABASE_URL ||= env.NEON_DATABASE_URL
  process.env.DATABASE_URL ||= env.DATABASE_URL

  return {
  plugins: [react(), {
    name: 'neon-api-dev',
    configureServer(server) {
      const middleware = (handle: typeof handleMovies) => async (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: (error?: Error) => void) => {
        if (!req.url) return next()
        try {
          const chunks: Buffer[] = []
          for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          const request = new Request(`http://localhost${req.url}`, {
            method: req.method,
            headers: Object.fromEntries(Object.entries(req.headers).flatMap(([key, value]) => value == null ? [] : [[key, Array.isArray(value) ? value.join(', ') : value]])),
            body: chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined,
          })
          const response = await handle(request, env.NEON_DATABASE_URL || env.DATABASE_URL)
          res.statusCode = response.status
          response.headers.forEach((value, key) => res.setHeader(key, value))
          res.end(await response.text())
        } catch (error) {
          next(error instanceof Error ? error : new Error('Neon API request failed.'))
        }
      }
      server.middlewares.use('/api/movies', middleware(handleMovies))
      server.middlewares.use('/api/state', middleware(handleAppState))
      server.middlewares.use('/api/wrapped', middleware(handleWrapped))
    },
  }],
  }
})
