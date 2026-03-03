import { AppEnv } from '../types'
import { Hono } from 'hono'
import * as jose from 'jose'
import { hashPassword, verifyPassword } from '../utils/password'
import { v4 as uuidv4 } from 'uuid'

const auth = new Hono<AppEnv>()

async function generateToken(payload: object, secret: string, expiresIn = '7d'): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + (7 * 24 * 60 * 60)
  const secretKey = new TextEncoder().encode(secret)
  return await new jose.SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(secretKey)
}

// POST /api/auth/register
auth.post('/register', async (c) => {
  try {
    const { email, name, password } = await c.req.json()

    if (!email || !name || !password) {
      return c.json({ success: false, error: 'Email, name and password are required' }, 400)
    }

    if (password.length < 8) {
      return c.json({ success: false, error: 'Password must be at least 8 characters' }, 400)
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      return c.json({ success: false, error: 'Invalid email format' }, 400)
    }

    // Check existing user
    const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(email.toLowerCase()).first()

    if (existing) {
      return c.json({ success: false, error: 'Email already registered' }, 409)
    }

    const passwordHash = await hashPassword(password)
    const userId = uuidv4()
    const now = new Date().toISOString()

    await c.env.DB.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, email_verified, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'user', 0, 1, ?, ?)
    `).bind(userId, email.toLowerCase(), name.trim(), passwordHash, now, now).run()

    const secret = c.env.JWT_SECRET || 'fallback-secret-change-in-prod'
    const token = await generateToken(
      { sub: userId, email: email.toLowerCase(), name: name.trim(), role: 'user' },
      secret
    )

    return c.json({
      success: true,
      data: {
        token,
        user: { id: userId, email: email.toLowerCase(), name: name.trim(), role: 'user' }
      }
    }, 201)
  } catch (err: any) {
    console.error('Register error:', err)
    return c.json({ success: false, error: 'Registration failed' }, 500)
  }
})

// POST /api/auth/login
auth.post('/login', async (c) => {
  try {
    const { email, password } = await c.req.json()

    if (!email || !password) {
      return c.json({ success: false, error: 'Email and password are required' }, 400)
    }

    const user = await c.env.DB.prepare(
      'SELECT * FROM users WHERE email = ? AND is_active = 1'
    ).bind(email.toLowerCase()).first() as any

    if (!user || !user.password_hash) {
      return c.json({ success: false, error: 'Invalid credentials' }, 401)
    }

    const valid = await verifyPassword(password, user.password_hash)
    if (!valid) {
      return c.json({ success: false, error: 'Invalid credentials' }, 401)
    }

    const secret = c.env.JWT_SECRET || 'fallback-secret-change-in-prod'
    const token = await generateToken(
      { sub: user.id, email: user.email, name: user.name, role: user.role },
      secret
    )

    return c.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          avatar: user.avatar
        }
      }
    })
  } catch (err: any) {
    console.error('Login error:', err)
    return c.json({ success: false, error: 'Login failed' }, 500)
  }
})

// POST /api/auth/google - Google OAuth
auth.post('/google', async (c) => {
  try {
    const { credential } = await c.req.json()
    if (!credential) {
      return c.json({ success: false, error: 'Google credential required' }, 400)
    }

    // Verify Google ID token
    const googleResponse = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${credential}`
    )
    if (!googleResponse.ok) {
      return c.json({ success: false, error: 'Invalid Google credential' }, 401)
    }
    const googleData = await googleResponse.json() as any

    if (!googleData.email) {
      return c.json({ success: false, error: 'Failed to get email from Google' }, 400)
    }

    const email = googleData.email.toLowerCase()
    const name = googleData.name || email.split('@')[0]
    const avatar = googleData.picture
    const googleId = googleData.sub

    let user = await c.env.DB.prepare(
      'SELECT * FROM users WHERE email = ? OR (oauth_provider = ? AND oauth_id = ?)'
    ).bind(email, 'google', googleId).first() as any

    if (!user) {
      const userId = uuidv4()
      const now = new Date().toISOString()
      await c.env.DB.prepare(`
        INSERT INTO users (id, email, name, avatar, role, oauth_provider, oauth_id, email_verified, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'user', 'google', ?, 1, 1, ?, ?)
      `).bind(userId, email, name, avatar || null, googleId, now, now).run()
      user = { id: userId, email, name, avatar, role: 'user' }
    } else {
      // Update avatar if changed
      if (avatar && avatar !== user.avatar) {
        await c.env.DB.prepare('UPDATE users SET avatar = ?, updated_at = ? WHERE id = ?')
          .bind(avatar, new Date().toISOString(), user.id).run()
      }
    }

    const secret = c.env.JWT_SECRET || 'fallback-secret-change-in-prod'
    const token = await generateToken(
      { sub: user.id, email: user.email, name: user.name, role: user.role },
      secret
    )

    return c.json({
      success: true,
      data: {
        token,
        user: { id: user.id, email: user.email, name: user.name, role: user.role, avatar: user.avatar }
      }
    })
  } catch (err: any) {
    console.error('Google OAuth error:', err)
    return c.json({ success: false, error: 'Google authentication failed' }, 500)
  }
})

// GET /api/auth/me
auth.get('/me', async (c) => {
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
    return c.json({ success: false, error: 'Not authenticated' }, 401)
  }

  try {
    const secret = new TextEncoder().encode(c.env.JWT_SECRET || 'fallback-secret-change-in-prod')
    const { payload } = await jose.jwtVerify(token, secret)
    const user = await c.env.DB.prepare(
      'SELECT id, email, name, avatar, role, created_at FROM users WHERE id = ? AND is_active = 1'
    ).bind(payload.sub).first()

    if (!user) return c.json({ success: false, error: 'User not found' }, 401)
    return c.json({ success: true, data: user })
  } catch (_) {
    return c.json({ success: false, error: 'Invalid token' }, 401)
  }
})

// POST /api/auth/logout
auth.post('/logout', async (c) => {
  return c.json({ success: true, message: 'Logged out successfully' })
})

export default auth
