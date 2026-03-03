import { Hono } from 'hono'
import { AppEnv, HotelSearchParams } from '../types'
import {
  AmadeusClient, TravelpayoutsClient,
  generateMockHotels, getCached, setCache, trackApiUsage
} from '../lib/travelApis'
import { optionalAuthMiddleware, rateLimitMiddleware } from '../middleware'
import { v4 as uuidv4 } from 'uuid'

const hotels = new Hono<AppEnv>()
hotels.use('*', optionalAuthMiddleware)
hotels.use('*', rateLimitMiddleware)

// GET /api/search/hotels
hotels.get('/', async (c) => {
  try {
    const q = c.req.query()
    const params: HotelSearchParams = {
      destination: q.destination || '',
      checkIn: q.checkIn || '',
      checkOut: q.checkOut || '',
      adults: parseInt(q.adults || '2'),
      children: q.children ? parseInt(q.children) : undefined,
      rooms: q.rooms ? parseInt(q.rooms) : 1,
      currency: q.currency || 'USD',
      radius: q.radius ? parseInt(q.radius) : 50,
      amenities: q.amenities ? q.amenities.split(',') : undefined,
      ratings: q.ratings ? q.ratings.split(',').map(Number) : undefined
    }

    if (!params.destination || !params.checkIn || !params.checkOut) {
      return c.json({ success: false, error: 'destination, checkIn, and checkOut are required' }, 400)
    }

    const sortBy = q.sortBy || 'price'
    const page = parseInt(q.page || '1')
    const perPage = parseInt(q.perPage || '20')
    const maxPrice = q.maxPrice ? parseFloat(q.maxPrice) : undefined
    const minRating = q.minRating ? parseFloat(q.minRating) : undefined
    const minStars = q.minStars ? parseInt(q.minStars) : undefined

    const cacheKey = `hotels:${JSON.stringify(params)}`
    const cached = await getCached(c.env.DB, cacheKey)
    if (cached) return c.json({ ...cached, meta: { ...cached.meta, cachedAt: new Date().toISOString() } })

    const start = Date.now()
    const results: any[] = []
    const errors: string[] = []
    const providers: string[] = []
    const user = c.get('user')

    // Amadeus Hotels
    if (c.env.AMADEUS_API_KEY && c.env.AMADEUS_API_SECRET) {
      try {
        const amadeus = new AmadeusClient(c.env.AMADEUS_API_KEY, c.env.AMADEUS_API_SECRET, c.env.AMADEUS_BASE_URL)
        const amadeusResults = await amadeus.searchHotels(params)
        results.push(...amadeusResults)
        providers.push('Amadeus')
        await trackApiUsage(c.env.DB, 'amadeus', 'hotel-offers', user?.id, Date.now() - start, 200)
      } catch (err: any) {
        errors.push(`Amadeus Hotels: ${err.message}`)
      }
    }

    // Travelpayouts Hotels
    if (c.env.TRAVELPAYOUTS_TOKEN) {
      try {
        const tp = new TravelpayoutsClient(c.env.TRAVELPAYOUTS_TOKEN)
        const tpResults = await tp.searchHotels(params)
        results.push(...tpResults)
        providers.push('Travelpayouts')
      } catch (err: any) {
        errors.push(`Travelpayouts Hotels: ${err.message}`)
      }
    }

    if (results.length === 0) {
      results.push(...generateMockHotels(params))
      providers.push('Demo Data')
    }

    // Apply filters
    let filtered = results
    if (maxPrice) filtered = filtered.filter(r => r.pricePerNight <= maxPrice)
    if (minRating) filtered = filtered.filter(r => (r.guestRating || 0) >= minRating)
    if (minStars) filtered = filtered.filter(r => r.starRating >= minStars)

    // Sort
    let sorted: any[]
    if (sortBy === 'price') sorted = filtered.sort((a, b) => a.pricePerNight - b.pricePerNight)
    else if (sortBy === 'rating') sorted = filtered.sort((a, b) => (b.guestRating || 0) - (a.guestRating || 0))
    else if (sortBy === 'stars') sorted = filtered.sort((a, b) => b.starRating - a.starRating)
    else sorted = filtered

    const total = sorted.length
    const paginated = sorted.slice((page - 1) * perPage, page * perPage)

    const searchId = uuidv4()
    await c.env.DB.prepare(`
      INSERT INTO searches (id, user_id, search_type, query_params, results_count, created_at)
      VALUES (?, ?, 'hotel', ?, ?, ?)
    `).bind(searchId, user?.id || null, JSON.stringify(params), total, new Date().toISOString()).run()

    const response = {
      success: true,
      data: paginated,
      meta: { total, page, perPage, providers, searchId },
      errors: errors.length ? errors : undefined
    }

    await setCache(c.env.DB, cacheKey, response, 600)
    return c.json(response)
  } catch (err: any) {
    console.error('Hotel search error:', err)
    return c.json({ success: false, error: 'Hotel search failed', details: err.message }, 500)
  }
})

export default hotels
