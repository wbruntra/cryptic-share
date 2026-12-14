import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import jwt from 'jsonwebtoken'
import { JWT_SECRET } from './config'
import { db } from './kysely/db'
import type { AuthUser } from './hono-middleware/auth'

// Import route modules
import { auth } from './hono-routes/auth'
import { puzzles } from './hono-routes/puzzles'
import { sessions } from './hono-routes/sessions'
import { clues } from './hono-routes/clues'
import { push } from './hono-routes/push'
import { adminSessions } from './hono-routes/admin-sessions'
import { adminExplanations } from './hono-routes/admin-explanations'
import { parsewords } from './hono-routes/parsewords'
import { adminChat } from './hono-routes/admin-chat'
import { createLogger } from './middleware/customLogger'

// Extend Hono context with our user type
type Variables = {
  user: AuthUser | null
}

// Create app with typed variables
export const app = new Hono<{ Variables: Variables }>()

app.use('*', createLogger({
  ignoredPatterns: [/^\/api\/sessions\/[^/]+\/cell$/, /^\/api\/sessions\/[^/]+\/cells$/],
  ignoredPaths: ['/api/notifications'],
  getUserId: (c) => c.get('user')?.id,
}))

// Auth middleware - extract user from JWT if present
app.use('/api/*', async (c, next) => {
  const authHeader = c.req.header('authorization') || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null

  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as AuthUser
      // Verify live admin status in DB so revoking admin takes effect immediately
      if (decoded.isAdmin) {
        const dbUser = await db
          .selectFrom('users')
          .select('is_admin')
          .where('id', '=', Number(decoded.id))
          .executeTakeFirst()
        decoded.isAdmin = Boolean(dbUser?.is_admin)
      }
      c.set('user', decoded)
    } catch {
      c.set('user', null)
    }
  } else {
    c.set('user', null)
  }

  await next()
})

// Consistent JSON error responses
app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status)
  }
  console.error('Unhandled error:', err)
  return c.json({ error: 'Internal server error' }, 500)
})

// Mount route modules
app.route('/api/auth', auth)
app.route('/api/puzzles', puzzles)
app.route('/api/sessions', sessions)
app.route('/api/clues', clues)
app.route('/api/push', push)
app.route('/api/admin/sessions', adminSessions)
app.route('/api/admin/explanations', adminExplanations)
app.route('/api/parsewords', parsewords)
app.route('/api/admin/chat', adminChat)

// Also mount reports under admin (proxies to admin-explanations)
app.get('/api/admin/reports', async (c) => {
  const url = new URL(c.req.url)
  url.pathname = '/api/admin/explanations/reports'
  const newReq = new Request(url.toString(), c.req.raw)
  return app.fetch(newReq, c.env)
})

// Default export for Bun.serve compatibility
export default app
