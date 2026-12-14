import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { Context, Next } from 'hono'
import { getConnInfo } from 'hono/bun'
import type { AuthUser } from '../hono-middleware/auth'
import { AuthService } from '../services/authService'

type Variables = { user: AuthUser | null }

const auth = new Hono<{ Variables: Variables }>()

// Simple in-memory fixed-window rate limiter for auth endpoints
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000 // 15 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 30
const rateLimitStore = new Map<string, { count: number; resetAt: number }>()

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/**
 * Client address for rate limiting. Header values are only trusted when the
 * request arrives from the local nginx proxy, which overwrites X-Real-IP with
 * $remote_addr. The first X-Forwarded-For entry is client-controlled, so it
 * is never used.
 */
export function clientIp(c: Context): string {
  let socketIp: string | undefined
  try {
    socketIp = getConnInfo(c).remote.address
  } catch {
    // No Bun server in context (e.g. app.request in tests)
  }

  if (socketIp && !LOOPBACK_ADDRESSES.has(socketIp)) {
    return socketIp
  }
  return c.req.header('x-real-ip')?.trim() || socketIp || 'unknown'
}

async function authRateLimit(c: Context, next: Next) {
  if (process.env.NODE_ENV === 'test') {
    return next()
  }

  const ip = clientIp(c)
  const key = `${c.req.path}:${ip}`
  const now = Date.now()

  const existing = rateLimitStore.get(key)
  if (!existing || existing.resetAt <= now) {
    if (rateLimitStore.size > 10_000) {
      for (const [k, v] of rateLimitStore) {
        if (v.resetAt <= now) rateLimitStore.delete(k)
      }
    }
    rateLimitStore.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
  } else if (existing.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    throw new HTTPException(429, { message: 'Too many requests, please try again later' })
  } else {
    existing.count++
  }

  return next()
}

// POST /api/auth/login
auth.post('/login', authRateLimit, async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const { username, password } = body

  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    throw new HTTPException(400, { message: 'Username and password are required' })
  }

  try {
    const result = await AuthService.login(username.trim(), password)
    return c.json(result)
  } catch (error: any) {
    if (error.message === 'Invalid credentials') {
      throw new HTTPException(401, { message: error.message })
    }
    console.error('Login error:', error)
    throw new HTTPException(500, { message: 'Login failed' })
  }
})

// POST /api/auth/register
auth.post('/register', authRateLimit, async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const { username, password } = body

  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    throw new HTTPException(400, { message: 'Username and password are required' })
  }

  const trimmedUsername = username.trim()
  if (trimmedUsername.length > 64) {
    throw new HTTPException(400, { message: 'Username must be at most 64 characters' })
  }
  if (password.length < 6 || password.length > 128) {
    throw new HTTPException(400, { message: 'Password must be between 6 and 128 characters' })
  }

  try {
    const result = await AuthService.register(trimmedUsername, password)
    return c.json(result)
  } catch (error: any) {
    if (error.message === 'Username already exists') {
      throw new HTTPException(400, { message: error.message })
    }
    console.error('Registration error:', error)
    throw new HTTPException(500, { message: 'Registration failed' })
  }
})

// GET /api/auth/me
auth.get('/me', (c) => {
  const user = c.get('user')
  if (!user) {
    throw new HTTPException(401, { message: 'Unauthorized' })
  }
  return c.json({ user })
})

export { auth }
