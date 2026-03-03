import { Hono } from 'hono'
import { AppEnv, FlightSearchParams } from '../types'
import {
  AmadeusClient, TravelpayoutsClient,
  generateMockFlights, getCached, setCache, trackApiUsage, sortAndScore
} from '../lib/travelApis'
import { optionalAuthMiddleware, rateLimitMiddleware } from '../middleware'
import { v4 as uuidv4 } from 'uuid'

const flights = new Hono<AppEnv>()
flights.use('*', optionalAuthMiddleware)
flights.use('*', rateLimitMiddleware)

// GET /api/search/flights
flights.get('/', async (c) => {
  try {
    const q = c.req.query()
    const params: FlightSearchParams = {
      origin: (q.origin || '').toUpperCase(),
      destination: (q.destination || '').toUpperCase(),
      departDate: q.departDate || '',
      returnDate: q.returnDate || undefined,
      adults: parseInt(q.adults || '1'),
      children: q.children ? parseInt(q.children) : undefined,
      infants: q.infants ? parseInt(q.infants) : undefined,
      cabinClass: (q.cabinClass as any) || 'economy',
      currency: q.currency || 'USD',
      nonStop: q.nonStop === 'true'
    }

    if (!params.origin || !params.destination || !params.departDate) {
      return c.json({ success: false, error: 'origin, destination, and departDate are required' }, 400)
    }

    const sortBy = q.sortBy || 'price'
    const page = parseInt(q.page || '1')
    const perPage = parseInt(q.perPage || '20')
    const maxPrice = q.maxPrice ? parseFloat(q.maxPrice) : undefined
    const maxStops = q.maxStops !== undefined ? parseInt(q.maxStops) : undefined

    const cacheKey = `flights:${JSON.stringify(params)}`
    const cached = await getCached(c.env.DB, cacheKey)
    if (cached) {
      return c.json({ ...cached, meta: { ...cached.meta, cachedAt: new Date().toISOString() } })
    }

    const start = Date.now()
    const results: any[] = []
    const errors: string[] = []
    const providers: string[] = []
    const user = c.get('user')

    // Try Amadeus API
    if (c.env.AMADEUS_API_KEY && c.env.AMADEUS_API_SECRET) {
      try {
        const amadeus = new AmadeusClient(c.env.AMADEUS_API_KEY, c.env.AMADEUS_API_SECRET, c.env.AMADEUS_BASE_URL)
        const amadeusResults = await amadeus.searchFlights(params)
        results.push(...amadeusResults)
        providers.push('Amadeus')
        await trackApiUsage(c.env.DB, 'amadeus', 'flight-offers', user?.id, Date.now() - start, 200)
      } catch (err: any) {
        errors.push(`Amadeus: ${err.message}`)
        await trackApiUsage(c.env.DB, 'amadeus', 'flight-offers', user?.id, Date.now() - start, 500, err.message)
      }
    }

    // Try Travelpayouts API
    if (c.env.TRAVELPAYOUTS_TOKEN) {
      try {
        const tp = new TravelpayoutsClient(c.env.TRAVELPAYOUTS_TOKEN)
        const tpResults = await tp.searchFlights(params)
        results.push(...tpResults)
        providers.push('Travelpayouts')
        await trackApiUsage(c.env.DB, 'travelpayouts', 'flights', user?.id, Date.now() - start, 200)
      } catch (err: any) {
        errors.push(`Travelpayouts: ${err.message}`)
      }
    }

    // Fallback to mock data
    if (results.length === 0) {
      results.push(...generateMockFlights(params))
      providers.push('Demo Data')
    }

    // Apply filters
    let filtered = results
    if (maxPrice) filtered = filtered.filter(r => r.price <= maxPrice)
    if (maxStops !== undefined) filtered = filtered.filter(r => r.stops <= maxStops)

    // Deduplicate
    const seen = new Set()
    const deduped = filtered.filter(r => {
      const key = `${r.airline}_${r.departTime}_${r.price}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })

    // Sort
    const sorted = sortAndScore(deduped, sortBy)
    const total = sorted.length
    const paginated = sorted.slice((page - 1) * perPage, page * perPage)

    // Track search
    const searchId = uuidv4()
    await c.env.DB.prepare(`
      INSERT INTO searches (id, user_id, search_type, query_params, results_count, created_at)
      VALUES (?, ?, 'flight', ?, ?, ?)
    `).bind(searchId, user?.id || null, JSON.stringify(params), total, new Date().toISOString()).run()

    const response = {
      success: true,
      data: paginated,
      meta: { total, page, perPage, providers, searchId },
      errors: errors.length ? errors : undefined
    }

    await setCache(c.env.DB, cacheKey, response, 300)
    return c.json(response)
  } catch (err: any) {
    console.error('Flight search error:', err)
    return c.json({ success: false, error: 'Flight search failed', details: err.message }, 500)
  }
})

export default flights
