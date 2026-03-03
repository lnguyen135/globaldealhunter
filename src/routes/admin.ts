import { Hono } from 'hono'
import { AppEnv } from '../types'
import { authMiddleware, adminMiddleware } from '../middleware'

const admin = new Hono<AppEnv>()
admin.use('*', authMiddleware)
admin.use('*', adminMiddleware)

// GET /api/admin/stats
admin.get('/stats', async (c) => {
  try {
    const [
      usersCount, bookingsCount, revenueRow, searchesCount,
      recentBookings, apiUsageStats, bookingsByType
    ] = await Promise.all([
      c.env.DB.prepare('SELECT COUNT(*) as cnt FROM users WHERE is_active = 1').first() as any,
      c.env.DB.prepare("SELECT COUNT(*) as cnt FROM bookings WHERE booking_status != 'cancelled'").first() as any,
      c.env.DB.prepare("SELECT SUM(amount) as total, SUM(commission_amount) as commission FROM bookings WHERE payment_status = 'completed'").first() as any,
      c.env.DB.prepare('SELECT COUNT(*) as cnt FROM searches').first() as any,
      c.env.DB.prepare("SELECT b.*, u.email, u.name FROM bookings b LEFT JOIN users u ON b.user_id = u.id ORDER BY b.created_at DESC LIMIT 10").all(),
      c.env.DB.prepare("SELECT api_name, COUNT(*) as cnt, AVG(response_time_ms) as avg_rt, SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as errors FROM api_usage GROUP BY api_name ORDER BY cnt DESC").all(),
      c.env.DB.prepare("SELECT booking_type, COUNT(*) as cnt, SUM(amount) as revenue FROM bookings GROUP BY booking_type").all()
    ])

    // Revenue last 30 days
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
    const monthlyRevenue = await c.env.DB.prepare(
      "SELECT DATE(created_at) as date, SUM(amount) as revenue, COUNT(*) as bookings FROM bookings WHERE created_at >= ? AND payment_status = 'completed' GROUP BY DATE(created_at) ORDER BY date"
    ).bind(thirtyDaysAgo).all()

    // New users last 30 days
    const newUsers = await c.env.DB.prepare(
      'SELECT DATE(created_at) as date, COUNT(*) as count FROM users WHERE created_at >= ? GROUP BY DATE(created_at) ORDER BY date'
    ).bind(thirtyDaysAgo).all()

    // Search by type
    const searchByType = await c.env.DB.prepare(
      'SELECT search_type, COUNT(*) as cnt FROM searches GROUP BY search_type ORDER BY cnt DESC'
    ).all()

    return c.json({
      success: true,
      data: {
        overview: {
          totalUsers: (usersCount as any)?.cnt || 0,
          totalBookings: (bookingsCount as any)?.cnt || 0,
          totalRevenue: (revenueRow as any)?.total || 0,
          totalCommission: (revenueRow as any)?.commission || 0,
          totalSearches: (searchesCount as any)?.cnt || 0
        },
        recentBookings: (recentBookings.results || []).map((b: any) => ({
          ...b,
          trip_data: JSON.parse(b.trip_data || '{}')
        })),
        apiUsage: apiUsageStats.results || [],
        bookingsByType: bookingsByType.results || [],
        monthlyRevenue: monthlyRevenue.results || [],
        newUsers: newUsers.results || [],
        searchByType: searchByType.results || []
      }
    })
  } catch (err: any) {
    console.error('Admin stats error:', err)
    return c.json({ success: false, error: 'Failed to get stats', details: err.message }, 500)
  }
})

// GET /api/admin/users
admin.get('/users', async (c) => {
  const page = parseInt(c.req.query('page') || '1')
  const perPage = parseInt(c.req.query('perPage') || '20')
  const offset = (page - 1) * perPage
  const search = c.req.query('search') || ''

  let query = 'SELECT id, email, name, role, is_active, email_verified, created_at FROM users'
  const binds: any[] = []
  if (search) {
    query += ' WHERE email LIKE ? OR name LIKE ?'
    binds.push(`%${search}%`, `%${search}%`)
  }
  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?'
  binds.push(perPage, offset)

  const users = await c.env.DB.prepare(query).bind(...binds).all()
  const count = await c.env.DB.prepare(
    `SELECT COUNT(*) as cnt FROM users${search ? ' WHERE email LIKE ? OR name LIKE ?' : ''}`
  ).bind(...(search ? [`%${search}%`, `%${search}%`] : [])).first() as any

  return c.json({
    success: true,
    data: users.results || [],
    meta: { total: (count as any)?.cnt || 0, page, perPage }
  })
})

// PUT /api/admin/users/:id
admin.put('/users/:id', async (c) => {
  try {
    const id = c.req.param('id')
    const { role, is_active } = await c.req.json()
    const updates: string[] = []
    const binds: any[] = []
    if (role !== undefined) { updates.push('role = ?'); binds.push(role) }
    if (is_active !== undefined) { updates.push('is_active = ?'); binds.push(is_active ? 1 : 0) }
    if (updates.length === 0) return c.json({ success: false, error: 'No updates provided' }, 400)
    binds.push(new Date().toISOString(), id)
    await c.env.DB.prepare(`UPDATE users SET ${updates.join(', ')}, updated_at = ? WHERE id = ?`).bind(...binds).run()
    return c.json({ success: true, message: 'User updated' })
  } catch (err: any) {
    return c.json({ success: false, error: 'Failed to update user' }, 500)
  }
})

// GET /api/admin/bookings
admin.get('/bookings', async (c) => {
  const page = parseInt(c.req.query('page') || '1')
  const perPage = parseInt(c.req.query('perPage') || '20')
  const offset = (page - 1) * perPage
  const status = c.req.query('status') || ''
  const type = c.req.query('type') || ''

  let query = 'SELECT b.*, u.email, u.name as user_name FROM bookings b LEFT JOIN users u ON b.user_id = u.id'
  const binds: any[] = []
  const conditions: string[] = []
  if (status) { conditions.push('b.booking_status = ?'); binds.push(status) }
  if (type) { conditions.push('b.booking_type = ?'); binds.push(type) }
  if (conditions.length) query += ' WHERE ' + conditions.join(' AND ')
  query += ' ORDER BY b.created_at DESC LIMIT ? OFFSET ?'
  binds.push(perPage, offset)

  const bookings = await c.env.DB.prepare(query).bind(...binds).all()
  const count = await c.env.DB.prepare(
    `SELECT COUNT(*) as cnt FROM bookings b${conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''}`
  ).bind(...binds.slice(0, -2)).first() as any

  return c.json({
    success: true,
    data: (bookings.results || []).map((b: any) => ({ ...b, trip_data: JSON.parse(b.trip_data || '{}') })),
    meta: { total: (count as any)?.cnt || 0, page, perPage }
  })
})

// GET /api/admin/api-usage
admin.get('/api-usage', async (c) => {
  const page = parseInt(c.req.query('page') || '1')
  const perPage = parseInt(c.req.query('perPage') || '50')
  const offset = (page - 1) * perPage
  const apiName = c.req.query('api') || ''

  let query = 'SELECT * FROM api_usage'
  const binds: any[] = []
  if (apiName) { query += ' WHERE api_name = ?'; binds.push(apiName) }
  query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?'
  binds.push(perPage, offset)

  const usage = await c.env.DB.prepare(query).bind(...binds).all()
  const count = await c.env.DB.prepare(
    `SELECT COUNT(*) as cnt FROM api_usage${apiName ? ' WHERE api_name = ?' : ''}`
  ).bind(...(apiName ? [apiName] : [])).first() as any

  return c.json({
    success: true,
    data: usage.results || [],
    meta: { total: (count as any)?.cnt || 0, page, perPage }
  })
})

// POST /api/admin/cache/clear
admin.post('/cache/clear', async (c) => {
  await c.env.DB.prepare('DELETE FROM search_cache WHERE expires_at < ?').bind(new Date().toISOString()).run()
  return c.json({ success: true, message: 'Expired cache cleared' })
})

export default admin
