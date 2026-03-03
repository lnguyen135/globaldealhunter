import { Hono } from 'hono'
import { AppEnv } from '../types'
import { authMiddleware, optionalAuthMiddleware } from '../middleware'
import { v4 as uuidv4 } from 'uuid'

const bookings = new Hono<AppEnv>()

// POST /api/bookings - Create a booking (affiliate redirect)
bookings.post('/', optionalAuthMiddleware, async (c) => {
  try {
    const user = c.get('user')
    const body = await c.req.json()
    const { booking_type, trip_data, amount, currency, affiliate_url, provider } = body

    if (!booking_type || !trip_data || !amount) {
      return c.json({ success: false, error: 'booking_type, trip_data, and amount are required' }, 400)
    }

    const id = uuidv4()
    const now = new Date().toISOString()
    const commissionRate = 0.03 // 3% base commission
    const commissionAmount = amount * commissionRate

    await c.env.DB.prepare(`
      INSERT INTO bookings (id, user_id, booking_type, trip_data, amount, currency, commission_amount, commission_rate, affiliate_url, provider, payment_status, booking_status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending', ?, ?)
    `).bind(
      id, user?.id || null, booking_type,
      JSON.stringify(trip_data), amount, currency || 'USD',
      commissionAmount, commissionRate,
      affiliate_url || null, provider || null,
      now, now
    ).run()

    // Track analytics
    if (user) {
      await c.env.DB.prepare(`
        INSERT INTO analytics_events (id, event_type, user_id, properties, created_at)
        VALUES (?, 'booking_initiated', ?, ?, ?)
      `).bind(uuidv4(), user.id, JSON.stringify({ booking_type, amount, provider }), now).run()
    }

    return c.json({
      success: true,
      data: {
        bookingId: id,
        affiliateUrl: affiliate_url,
        amount,
        currency: currency || 'USD'
      }
    }, 201)
  } catch (err: any) {
    console.error('Booking error:', err)
    return c.json({ success: false, error: 'Booking failed', details: err.message }, 500)
  }
})

// POST /api/bookings/:id/confirm
bookings.post('/:id/confirm', authMiddleware, async (c) => {
  try {
    const id = c.req.param('id')
    const user = c.get('user')!
    const { booking_ref } = await c.req.json()
    const now = new Date().toISOString()

    await c.env.DB.prepare(`
      UPDATE bookings SET booking_status = 'confirmed', booking_ref = ?, payment_status = 'completed', updated_at = ?
      WHERE id = ? AND user_id = ?
    `).bind(booking_ref || null, now, id, user.id).run()

    return c.json({ success: true, message: 'Booking confirmed' })
  } catch (err: any) {
    return c.json({ success: false, error: 'Confirmation failed' }, 500)
  }
})

// GET /api/bookings/:id
bookings.get('/:id', authMiddleware, async (c) => {
  const id = c.req.param('id')
  const user = c.get('user')!
  const booking = await c.env.DB.prepare(
    'SELECT * FROM bookings WHERE id = ? AND user_id = ?'
  ).bind(id, user.id).first() as any

  if (!booking) return c.json({ success: false, error: 'Booking not found' }, 404)
  return c.json({ success: true, data: { ...booking, trip_data: JSON.parse(booking.trip_data) } })
})

// POST /api/bookings/stripe/create-intent
bookings.post('/stripe/create-intent', authMiddleware, async (c) => {
  try {
    if (!c.env.STRIPE_SECRET_KEY) {
      return c.json({ success: false, error: 'Payment processing not configured' }, 503)
    }

    const user = c.get('user')!
    const { amount, currency, booking_type, description } = await c.req.json()

    // Call Stripe API directly (REST)
    const stripeResponse = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${c.env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        amount: String(Math.round(amount * 100)),
        currency: currency || 'usd',
        description: description || `${booking_type} booking`,
        'metadata[user_id]': user.id,
        'metadata[booking_type]': booking_type
      })
    })

    if (!stripeResponse.ok) {
      const err = await stripeResponse.json() as any
      return c.json({ success: false, error: err.error?.message || 'Payment setup failed' }, 400)
    }

    const intent = await stripeResponse.json() as any
    return c.json({ success: true, data: { clientSecret: intent.client_secret, paymentIntentId: intent.id } })
  } catch (err: any) {
    return c.json({ success: false, error: 'Payment setup failed', details: err.message }, 500)
  }
})

export default bookings
