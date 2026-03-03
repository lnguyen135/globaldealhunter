import { Context, Next } from 'hono'
import { AppEnv, JWTPayload } from '../types'
import * as jose from 'jose'

export async function authMiddleware(c: Context<AppEnv>, next: Next) {
  const authHeader = c.req.header('Authorization')
  const cookieHeader = c.req.header('Cookie')

  let token: string | null = null

  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.slice(7)
  } else if (cookieHeader) {
    const match = cookieHeader.match(/auth_token=([^;]+)/)
    if (match) token = match[1]
  }

  if (!token) {
    return c.json({ success: false, error: 'Authentication required' }, 401)
  }

  try {
    const secret = new TextEncoder().encode(c.env.JWT_SECRET || 'fallback-secret-change-in-prod')
    const { payload } = await jose.jwtVerify(token, secret)
    c.set('jwtPayload', payload as unknown as JWTPayload)

    // Load user from DB
    const user = await c.env.DB.prepare(
      'SELECT * FROM users WHERE id = ? AND is_active = 1'
    ).bind(payload.sub).first()

    if (!user) {
      return c.json({ success: false, error: 'User not found or inactive' }, 401)
    }

    c.set('user', user as any)
    await next()
  } catch (err) {
    return c.json({ success: false, error: 'Invalid or expired token' }, 401)
  }
}

export async function optionalAuthMiddleware(c: Context<AppEnv>, next: Next) {
  const authHeader = c.req.header('Authorization')
  const cookieHeader = c.req.header('Cookie')

  let token: string | null = null

  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.slice(7)
  } else if (cookieHeader) {
    const match = cookieHeader.match(/auth_token=([^;]+)/)
    if (match) token = match[1]
  }

  if (token) {
    try {
      const secret = new TextEncoder().encode(c.env.JWT_SECRET || 'fallback-secret-change-in-prod')
      const { payload } = await jose.jwtVerify(token, secret)
      c.set('jwtPayload', payload as unknown as JWTPayload)

      const user = await c.env.DB.prepare(
        'SELECT * FROM users WHERE id = ? AND is_active = 1'
      ).bind(payload.sub).first()

      if (user) {
        c.set('user', user as any)
      }
    } catch (_) {}
  }

  await next()
}

export function adminMiddleware(c: Context<AppEnv>, next: Next) {
  const user = c.get('user')
  if (!user || user.role !== 'admin') {
    return c.json({ success: false, error: 'Admin access required' }, 403)
  }
  return next()
}

export async function rateLimitMiddleware(c: Context<AppEnv>, next: Next) {
  const ip = c.req.header('CF-Connecting-IP') ||
    c.req.header('X-Forwarded-For') ||
    c.req.header('X-Real-IP') || 'unknown'

  const user = c.get('user')
  const identifier = user ? `user:${user.id}` : `ip:${ip}`
  const endpoint = new URL(c.req.url).pathname

  const limit = user ? 120 : 30
  const windowMs = 60 * 1000 // 1 minute window
  const now = new Date()
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs).toISOString()

  try {
    const existing = await c.env.DB.prepare(
      'SELECT request_count FROM rate_limits WHERE identifier = ? AND endpoint = ? AND window_start = ?'
    ).bind(identifier, endpoint, windowStart).first()

    if (existing) {
      if ((existing as any).request_count >= limit) {
        c.header('X-RateLimit-Limit', String(limit))
        c.header('X-RateLimit-Remaining', '0')
        c.header('Retry-After', '60')
        return c.json({ success: false, error: 'Rate limit exceeded. Please try again later.' }, 429)
      }
      await c.env.DB.prepare(
        'UPDATE rate_limits SET request_count = request_count + 1 WHERE identifier = ? AND endpoint = ? AND window_start = ?'
      ).bind(identifier, endpoint, windowStart).run()
    } else {
      await c.env.DB.prepare(
        'INSERT OR IGNORE INTO rate_limits (id, identifier, endpoint, request_count, window_start) VALUES (?, ?, ?, 1, ?)'
      ).bind(crypto.randomUUID(), identifier, endpoint, windowStart).run()
    }

    const remaining = Math.max(0, limit - ((existing as any)?.request_count || 0) - 1)
    c.header('X-RateLimit-Limit', String(limit))
    c.header('X-RateLimit-Remaining', String(remaining))
  } catch (_) {}

  await next()
}

export async function loggingMiddleware(c: Context<AppEnv>, next: Next) {
  const requestId = crypto.randomUUID()
  c.set('requestId', requestId)
  c.header('X-Request-ID', requestId)
  const start = Date.now()
  await next()
  const duration = Date.now() - start
  console.log(JSON.stringify({
    requestId,
    method: c.req.method,
    path: new URL(c.req.url).pathname,
    status: c.res.status,
    duration,
    timestamp: new Date().toISOString()
  }))
}

export function corsMiddleware(c: Context<AppEnv>, next: Next) {
  c.header('Access-Control-Allow-Origin', '*')
  c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
  c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204)
  }
  return next()
}

export function securityHeadersMiddleware(c: Context<AppEnv>, next: Next) {
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('X-Frame-Options', 'DENY')
  c.header('X-XSS-Protection', '1; mode=block')
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  return next()
}
