import { Hono } from 'hono'
import { AppEnv } from '../types'
import { authMiddleware } from '../middleware'
import { v4 as uuidv4 } from 'uuid'

const user = new Hono<AppEnv>()
user.use('*', authMiddleware)

// GET /api/user/profile
user.get('/profile', async (c) => {
  const u = c.get('user')!
  return c.json({
    success: true,
    data: {
      id: u.id, email: u.email, name: u.name,
      avatar: u.avatar, role: u.role,
      emailVerified: u.email_verified,
      createdAt: u.created_at
    }
  })
})

// PUT /api/user/profile
user.put('/profile', async (c) => {
  try {
    const u = c.get('user')!
    const { name, avatar } = await c.req.json()
    const now = new Date().toISOString()
    await c.env.DB.prepare('UPDATE users SET name = ?, avatar = ?, updated_at = ? WHERE id = ?')
      .bind(name || u.name, avatar || u.avatar, now, u.id).run()
    return c.json({ success: true, data: { name: name || u.name, avatar: avatar || u.avatar } })
  } catch (err: any) {
    return c.json({ success: false, error: 'Profile update failed' }, 500)
  }
})

// GET /api/user/saved-trips
user.get('/saved-trips', async (c) => {
  const u = c.get('user')!
  const page = parseInt(c.req.query('page') || '1')
  const perPage = parseInt(c.req.query('perPage') || '20')
  const offset = (page - 1) * perPage
  const tripType = c.req.query('type')

  let query = 'SELECT * FROM saved_trips WHERE user_id = ?'
  const binds: any[] = [u.id]
  if (tripType) { query += ' AND trip_type = ?'; binds.push(tripType) }
  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?'
  binds.push(perPage, offset)

  const trips = await c.env.DB.prepare(query).bind(...binds).all()
  const count = await c.env.DB.prepare(
    `SELECT COUNT(*) as cnt FROM saved_trips WHERE user_id = ?${tripType ? ' AND trip_type = ?' : ''}`
  ).bind(...(tripType ? [u.id, tripType] : [u.id])).first() as any

  return c.json({
    success: true,
    data: (trips.results || []).map((t: any) => ({ ...t, trip_data: JSON.parse(t.trip_data) })),
    meta: { total: count?.cnt || 0, page, perPage }
  })
})

// POST /api/user/saved-trips
user.post('/saved-trips', async (c) => {
  try {
    const u = c.get('user')!
    const { title, trip_type, trip_data, price, currency, notes } = await c.req.json()
    if (!title || !trip_type || !trip_data) {
      return c.json({ success: false, error: 'title, trip_type, and trip_data are required' }, 400)
    }
    const id = uuidv4()
    const now = new Date().toISOString()
    await c.env.DB.prepare(`
      INSERT INTO saved_trips (id, user_id, title, trip_type, trip_data, price, currency, notes, is_booked, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).bind(id, u.id, title, trip_type, JSON.stringify(trip_data), price || null, currency || 'USD', notes || null, now, now).run()
    return c.json({ success: true, data: { id, title, trip_type, price, currency } }, 201)
  } catch (err: any) {
    return c.json({ success: false, error: 'Failed to save trip' }, 500)
  }
})

// DELETE /api/user/saved-trips/:id
user.delete('/saved-trips/:id', async (c) => {
  try {
    const u = c.get('user')!
    const id = c.req.param('id')
    await c.env.DB.prepare('DELETE FROM saved_trips WHERE id = ? AND user_id = ?').bind(id, u.id).run()
    return c.json({ success: true, message: 'Trip removed' })
  } catch (err: any) {
    return c.json({ success: false, error: 'Failed to remove trip' }, 500)
  }
})

// GET /api/user/bookings
user.get('/bookings', async (c) => {
  const u = c.get('user')!
  const page = parseInt(c.req.query('page') || '1')
  const perPage = parseInt(c.req.query('perPage') || '20')
  const offset = (page - 1) * perPage
  const status = c.req.query('status')

  let query = 'SELECT * FROM bookings WHERE user_id = ?'
  const binds: any[] = [u.id]
  if (status) { query += ' AND booking_status = ?'; binds.push(status) }
  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?'
  binds.push(perPage, offset)

  const bookings = await c.env.DB.prepare(query).bind(...binds).all()
  const count = await c.env.DB.prepare(
    `SELECT COUNT(*) as cnt FROM bookings WHERE user_id = ?${status ? ' AND booking_status = ?' : ''}`
  ).bind(...(status ? [u.id, status] : [u.id])).first() as any

  return c.json({
    success: true,
    data: (bookings.results || []).map((b: any) => ({ ...b, trip_data: JSON.parse(b.trip_data) })),
    meta: { total: count?.cnt || 0, page, perPage }
  })
})

// GET /api/user/search-history
user.get('/search-history', async (c) => {
  const u = c.get('user')!
  const searches = await c.env.DB.prepare(
    'SELECT * FROM searches WHERE user_id = ? ORDER BY created_at DESC LIMIT 20'
  ).bind(u.id).all()
  return c.json({
    success: true,
    data: (searches.results || []).map((s: any) => ({ ...s, query_params: JSON.parse(s.query_params) }))
  })
})

export default user
