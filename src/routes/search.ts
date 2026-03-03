import { Hono } from 'hono'
import { AppEnv } from '../types'
import { generateMockCars, generateMockCruises, generateMockPackages, getCached, setCache } from '../lib/travelApis'
import { optionalAuthMiddleware, rateLimitMiddleware } from '../middleware'
import { v4 as uuidv4 } from 'uuid'

const other = new Hono<AppEnv>()
other.use('*', optionalAuthMiddleware)
other.use('*', rateLimitMiddleware)

// GET /api/search/cars
other.get('/cars', async (c) => {
  try {
    const q = c.req.query()
    const params = {
      pickupLocation: q.pickupLocation || '',
      dropoffLocation: q.dropoffLocation || q.pickupLocation || '',
      pickupDate: q.pickupDate || '',
      pickupTime: q.pickupTime || '10:00',
      dropoffDate: q.dropoffDate || '',
      dropoffTime: q.dropoffTime || '10:00',
      driverAge: q.driverAge ? parseInt(q.driverAge) : 30,
      currency: q.currency || 'USD'
    }

    if (!params.pickupLocation || !params.pickupDate || !params.dropoffDate) {
      return c.json({ success: false, error: 'pickupLocation, pickupDate, and dropoffDate are required' }, 400)
    }

    const cacheKey = `cars:${JSON.stringify(params)}`
    const cached = await getCached(c.env.DB, cacheKey)
    if (cached) return c.json({ ...cached, meta: { ...cached.meta, cachedAt: new Date().toISOString() } })

    const user = c.get('user')
    let results = generateMockCars(params)

    const sortBy = q.sortBy || 'price'
    const maxPrice = q.maxPrice ? parseFloat(q.maxPrice) : undefined
    const carType = q.carType

    if (maxPrice) results = results.filter(r => r.pricePerDay <= maxPrice)
    if (carType) results = results.filter(r => r.carCategory.toLowerCase() === carType.toLowerCase())

    if (sortBy === 'price') results.sort((a, b) => a.pricePerDay - b.pricePerDay)
    else if (sortBy === 'price_desc') results.sort((a, b) => b.pricePerDay - a.pricePerDay)

    const page = parseInt(q.page || '1')
    const perPage = parseInt(q.perPage || '20')
    const total = results.length
    const paginated = results.slice((page - 1) * perPage, page * perPage)
    const searchId = uuidv4()

    await c.env.DB.prepare(`
      INSERT INTO searches (id, user_id, search_type, query_params, results_count, created_at)
      VALUES (?, ?, 'car', ?, ?, ?)
    `).bind(searchId, user?.id || null, JSON.stringify(params), total, new Date().toISOString()).run()

    const response = { success: true, data: paginated, meta: { total, page, perPage, providers: ['Demo Data'], searchId } }
    await setCache(c.env.DB, cacheKey, response, 600)
    return c.json(response)
  } catch (err: any) {
    return c.json({ success: false, error: 'Car rental search failed', details: err.message }, 500)
  }
})

// GET /api/search/cruises
other.get('/cruises', async (c) => {
  try {
    const q = c.req.query()
    const params = {
      destination: q.destination || '',
      departurePort: q.departurePort || '',
      departDate: q.departDate || '',
      duration: q.duration || '',
      adults: parseInt(q.adults || '2'),
      children: q.children ? parseInt(q.children) : 0,
      currency: q.currency || 'USD'
    }

    const cacheKey = `cruises:${JSON.stringify(params)}`
    const cached = await getCached(c.env.DB, cacheKey)
    if (cached) return c.json({ ...cached, meta: { ...cached.meta, cachedAt: new Date().toISOString() } })

    const user = c.get('user')
    let results = generateMockCruises(params)

    const sortBy = q.sortBy || 'price'
    const maxPrice = q.maxPrice ? parseFloat(q.maxPrice) : undefined
    const destination = q.destination

    if (maxPrice) results = results.filter(r => r.pricePerPerson <= maxPrice)
    if (destination) results = results.filter(r => r.destination.toLowerCase().includes(destination.toLowerCase()))

    if (sortBy === 'price') results.sort((a, b) => a.pricePerPerson - b.pricePerPerson)
    else if (sortBy === 'rating') results.sort((a: any, b: any) => (b.guestRating || 0) - (a.guestRating || 0))
    else if (sortBy === 'duration') results.sort((a, b) => a.duration - b.duration)

    const page = parseInt(q.page || '1')
    const perPage = parseInt(q.perPage || '20')
    const total = results.length
    const paginated = results.slice((page - 1) * perPage, page * perPage)
    const searchId = uuidv4()

    await c.env.DB.prepare(`
      INSERT INTO searches (id, user_id, search_type, query_params, results_count, created_at)
      VALUES (?, ?, 'cruise', ?, ?, ?)
    `).bind(searchId, user?.id || null, JSON.stringify(params), total, new Date().toISOString()).run()

    const response = { success: true, data: paginated, meta: { total, page, perPage, providers: ['Demo Data'], searchId } }
    await setCache(c.env.DB, cacheKey, response, 600)
    return c.json(response)
  } catch (err: any) {
    return c.json({ success: false, error: 'Cruise search failed', details: err.message }, 500)
  }
})

// GET /api/search/packages
other.get('/packages', async (c) => {
  try {
    const q = c.req.query()
    const params = {
      origin: (q.origin || 'NYC').toUpperCase(),
      destination: q.destination || '',
      departDate: q.departDate || '',
      returnDate: q.returnDate || '',
      adults: parseInt(q.adults || '2'),
      children: q.children ? parseInt(q.children) : 0,
      currency: q.currency || 'USD'
    }

    if (!params.departDate || !params.returnDate) {
      return c.json({ success: false, error: 'departDate and returnDate are required' }, 400)
    }

    const cacheKey = `packages:${JSON.stringify(params)}`
    const cached = await getCached(c.env.DB, cacheKey)
    if (cached) return c.json({ ...cached, meta: { ...cached.meta, cachedAt: new Date().toISOString() } })

    const user = c.get('user')
    let results = generateMockPackages(params)

    const sortBy = q.sortBy || 'price'
    const maxPrice = q.maxPrice ? parseFloat(q.maxPrice) : undefined

    if (maxPrice) results = results.filter(r => r.pricePerPerson <= maxPrice)

    if (sortBy === 'price') results.sort((a, b) => a.pricePerPerson - b.pricePerPerson)
    else if (sortBy === 'savings') results.sort((a: any, b: any) => (b.savings || 0) - (a.savings || 0))
    else if (sortBy === 'score') results.sort((a: any, b: any) => (b.score || 0) - (a.score || 0))

    const page = parseInt(q.page || '1')
    const perPage = parseInt(q.perPage || '20')
    const total = results.length
    const paginated = results.slice((page - 1) * perPage, page * perPage)
    const searchId = uuidv4()

    await c.env.DB.prepare(`
      INSERT INTO searches (id, user_id, search_type, query_params, results_count, created_at)
      VALUES (?, ?, 'package', ?, ?, ?)
    `).bind(searchId, user?.id || null, JSON.stringify(params), total, new Date().toISOString()).run()

    const response = { success: true, data: paginated, meta: { total, page, perPage, providers: ['Demo Data'], searchId } }
    await setCache(c.env.DB, cacheKey, response, 600)
    return c.json(response)
  } catch (err: any) {
    return c.json({ success: false, error: 'Package search failed', details: err.message }, 500)
  }
})

// GET /api/search/resorts
other.get('/resorts', async (c) => {
  try {
    const q = c.req.query()
    const params = {
      destination: q.destination || '',
      checkIn: q.checkIn || '',
      checkOut: q.checkOut || '',
      adults: parseInt(q.adults || '2'),
      children: q.children ? parseInt(q.children) : 0,
      rooms: parseInt(q.rooms || '1'),
      currency: q.currency || 'USD',
      amenities: ['Pool', 'Spa', 'Beach'],
      ratings: [4, 5]
    }

    if (!params.destination || !params.checkIn || !params.checkOut) {
      return c.json({ success: false, error: 'destination, checkIn, and checkOut are required' }, 400)
    }

    // Reuse hotel search with resort-specific filters
    const { generateMockHotels: hotels } = await import('../lib/travelApis')
    let results = hotels(params).filter(h => h.starRating >= 4)

    const sortBy = q.sortBy || 'rating'
    if (sortBy === 'price') results.sort((a, b) => a.pricePerNight - b.pricePerNight)
    else if (sortBy === 'rating') results.sort((a, b) => (b.guestRating || 0) - (a.guestRating || 0))

    const page = parseInt(q.page || '1')
    const perPage = parseInt(q.perPage || '20')
    const total = results.length
    const paginated = results.slice((page - 1) * perPage, page * perPage)
    const searchId = uuidv4()
    const user = c.get('user')

    await c.env.DB.prepare(`
      INSERT INTO searches (id, user_id, search_type, query_params, results_count, created_at)
      VALUES (?, ?, 'resort', ?, ?, ?)
    `).bind(searchId, user?.id || null, JSON.stringify(params), total, new Date().toISOString()).run()

    return c.json({ success: true, data: paginated, meta: { total, page, perPage, providers: ['Demo Data'], searchId } })
  } catch (err: any) {
    return c.json({ success: false, error: 'Resort search failed', details: err.message }, 500)
  }
})

export default other
