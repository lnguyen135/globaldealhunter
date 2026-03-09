/**
 * /api/search-flights  – fast D1-backed flight search
 * ─────────────────────────────────────────────────────────────────────────────
 * Query params:
 *   origin      IATA  (required)
 *   destination IATA  (required)
 *   date        YYYY-MM-DD  (required)
 *   cabin       economy | business | first  (default: economy)
 *   sort        price | score | duration | departure  (default: price)
 *   maxPrice    number
 *   airline     IATA code filter (comma-separated)
 *   page        (default: 1)
 *   perPage     (default: 20, max: 100)
 *
 * Caching strategy:
 *   1. Check Cloudflare Cache API (shared edge cache, 10 min TTL)
 *   2. If miss → query D1 flight_deals + flights join
 *   3. Store result in Cache API for next requester on same PoP
 *
 * NO AviationStack calls are made here – data always comes from D1.
 */

import { Hono } from 'hono'
import { AppEnv } from '../types'
import { optionalAuthMiddleware, rateLimitMiddleware } from '../middleware'
import { runIngestion } from '../lib/ingestion'
import { v4 as uuidv4 } from 'uuid'

const searchFlightsRouter = new Hono<AppEnv>()
searchFlightsRouter.use('*', optionalAuthMiddleware)
searchFlightsRouter.use('*', rateLimitMiddleware)

// ─── Cache helpers ────────────────────────────────────────────────────────────

const CACHE_TTL_SECONDS   = 600    // 10 minutes in Cache API
const CACHE_TTL_POPULAR   = 900    // 15 minutes for popular routes
const POPULAR_PAIRS = new Set([
  'JFK-LAX','LAX-JFK','JFK-LHR','LHR-JFK','JFK-CDG','CDG-JFK',
  'LAX-LHR','LHR-LAX','DXB-LHR','LHR-DXB','JFK-NRT','NRT-JFK',
])

function cacheKeyUrl(origin: string, dest: string, date: string, cabin: string, sort: string): string {
  return `https://cache.globaldeal-hunter.pages.dev/search-flights/${origin}/${dest}/${date}/${cabin}/${sort}`
}

async function getFromCache(key: string): Promise<Response | null> {
  try {
    const cache = (caches as any).default
    return await cache.match(new Request(key))
  } catch { return null }
}

async function putInCache(key: string, data: unknown, ttl: number): Promise<void> {
  try {
    const cache   = (caches as any).default
    const body    = JSON.stringify(data)
    const headers = new Headers({
      'Content-Type':  'application/json',
      'Cache-Control': `public, max-age=${ttl}`,
      'X-GDH-Cache':   'HIT',
    })
    await cache.put(new Request(key), new Response(body, { headers }))
  } catch (e) {
    console.warn('[Cache] put failed:', e)
  }
}

// ─── D1 query ─────────────────────────────────────────────────────────────────

interface DealRow {
  deal_id:          string
  flight_id:        string | null
  flight_number:    string | null
  airline_iata:     string
  airline_name:     string | null
  origin_iata:      string
  destination_iata: string
  origin_city:      string | null
  destination_city: string | null
  departure_date:   string
  departure_time:   string | null
  arrival_time:     string | null
  duration_mins:    number | null
  status:           string | null
  terminal_dep:     string | null
  gate_dep:         string | null
  price:            number
  currency:         string
  cabin_class:      string
  deal_score:       number
  is_best_deal:     number
  affiliate_url:    string | null
  aircraft_type:    string | null
}

async function queryDeals(
  db: D1Database,
  origin: string,
  destination: string,
  date: string,
  cabin: string,
  sort: string,
  maxPrice: number | null,
  airlineFilter: string[],
  limit: number,
  offset: number,
): Promise<{ rows: DealRow[]; total: number }> {

  const conditions: string[] = [
    "fd.origin_iata = ?",
    "fd.destination_iata = ?",
    "fd.departure_date = ?",
    "fd.cabin_class = ?",
    "(fd.expires_at IS NULL OR fd.expires_at > datetime('now'))",
  ]
  const params: (string | number)[] = [origin, destination, date, cabin]

  if (maxPrice !== null) {
    conditions.push("fd.price <= ?")
    params.push(maxPrice)
  }
  if (airlineFilter.length > 0) {
    const placeholders = airlineFilter.map(() => '?').join(',')
    conditions.push(`fd.airline_iata IN (${placeholders})`)
    params.push(...airlineFilter)
  }

  const whereClause = conditions.join(' AND ')

  const orderClause = {
    price:     'fd.price ASC, fd.deal_score DESC',
    score:     'fd.deal_score DESC, fd.price ASC',
    duration:  'f.duration_mins ASC NULLS LAST, fd.price ASC',
    departure: 'f.departure_time ASC, fd.price ASC',
  }[sort] ?? 'fd.price ASC, fd.deal_score DESC'

  const countSql = `
    SELECT COUNT(*) as cnt
    FROM flight_deals fd
    LEFT JOIN flights f ON fd.flight_id = f.id
    WHERE ${whereClause}
  `

  const dataSql = `
    SELECT
      fd.id            AS deal_id,
      fd.flight_id,
      f.flight_number,
      fd.airline_iata,
      al.airline_name,
      fd.origin_iata,
      fd.destination_iata,
      r.origin_city,
      r.destination_city,
      fd.departure_date,
      f.departure_time,
      f.arrival_time,
      f.duration_mins,
      f.status,
      f.terminal_dep,
      f.gate_dep,
      fd.price,
      fd.currency,
      fd.cabin_class,
      fd.deal_score,
      fd.is_best_deal,
      fd.affiliate_url,
      f.aircraft_type
    FROM flight_deals fd
    LEFT JOIN flights  f  ON fd.flight_id      = f.id
    LEFT JOIN airlines al ON fd.airline_iata    = al.iata_code
    LEFT JOIN routes   r  ON fd.route_id        = r.id
    WHERE ${whereClause}
    ORDER BY ${orderClause}
    LIMIT ? OFFSET ?
  `

  const [countRes, dataRes] = await db.batch([
    db.prepare(countSql).bind(...params),
    db.prepare(dataSql).bind(...params, limit, offset),
  ])

  const total = (countRes.results[0] as any)?.cnt ?? 0
  const rows  = (dataRes.results as DealRow[]) ?? []

  return { rows, total }
}

// ─── Shape the API response ───────────────────────────────────────────────────

function shapeDeal(row: DealRow) {
  return {
    id:              row.deal_id,
    flightId:        row.flight_id,
    flightNumber:    row.flight_number,
    airline:         row.airline_name  || row.airline_iata,
    airlineCode:     row.airline_iata,
    origin:          row.origin_iata,
    destination:     row.destination_iata,
    originCity:      row.origin_city,
    destinationCity: row.destination_city,
    departureDate:   row.departure_date,
    departureTime:   row.departure_time,
    arrivalTime:     row.arrival_time,
    durationMins:    row.duration_mins,
    status:          row.status || 'scheduled',
    terminal:        row.terminal_dep,
    gate:            row.gate_dep,
    price:           row.price,
    currency:        row.currency,
    cabinClass:      row.cabin_class,
    dealScore:       row.deal_score,
    isBestDeal:      row.is_best_deal === 1,
    aircraftType:    row.aircraft_type,
    affiliateUrl:    row.affiliate_url
      || `https://www.aviasales.com/?origin=${row.origin_iata}&destination=${row.destination_iata}&depart_date=${row.departure_date}&adults=1`,
  }
}

// ─── GET /api/search-flights ──────────────────────────────────────────────────

searchFlightsRouter.get('/', async (c) => {
  const q = c.req.query()

  const origin      = (q.origin      || '').toUpperCase().trim()
  const destination = (q.destination || '').toUpperCase().trim()
  const date        = (q.date        || '').trim()
  const cabin       = (q.cabin       || 'economy').toLowerCase()
  const sort        = (q.sort        || 'price').toLowerCase()
  const maxPrice    = q.maxPrice ? parseFloat(q.maxPrice) : null
  const airlineFilter = q.airline ? q.airline.toUpperCase().split(',').map(s => s.trim()) : []
  const page        = Math.max(1, parseInt(q.page    || '1'))
  const perPage     = Math.min(100, Math.max(1, parseInt(q.perPage || '20')))
  const offset      = (page - 1) * perPage

  // Validate required params
  if (!origin || !destination || !date) {
    return c.json({
      success: false,
      error:   'origin, destination, and date are required',
      example: '/api/search-flights?origin=JFK&destination=LAX&date=2026-04-01',
    }, 400)
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return c.json({ success: false, error: 'date must be YYYY-MM-DD format' }, 400)
  }

  const validCabins = ['economy','premium_economy','business','first']
  if (!validCabins.includes(cabin)) {
    return c.json({ success: false, error: `cabin must be one of: ${validCabins.join(', ')}` }, 400)
  }

  // ── 1. Try Cache API ────────────────────────────────────────────────────────
  const cacheKey = cacheKeyUrl(origin, destination, date, cabin, sort)
  const cached   = await getFromCache(cacheKey)
  if (cached) {
    const body = await cached.json()
    return c.json({ ...(body as object), meta: { ...(body as any).meta, source: 'cache' } })
  }

  // ── 2. Query D1 ─────────────────────────────────────────────────────────────
  const t0 = Date.now()
  try {
    const { rows, total } = await queryDeals(
      c.env.DB, origin, destination, date,
      cabin, sort, maxPrice, airlineFilter, perPage, offset,
    )

    const deals = rows.map(shapeDeal)

    // ── 3. Track search in D1 ────────────────────────────────────────────────
    const searchId = uuidv4()
    const user     = c.get('user')
    c.executionCtx?.waitUntil(
      c.env.DB.prepare(`
        INSERT INTO searches (id, user_id, search_type, query_params, results_count, created_at)
        VALUES (?, ?, 'flight', ?, ?, ?)
      `).bind(searchId, user?.id || null, JSON.stringify({ origin, destination, date, cabin }), total, new Date().toISOString()).run()
    )

    const responseBody = {
      success: true,
      data:    deals,
      meta: {
        total,
        page,
        perPage,
        totalPages:  Math.ceil(total / perPage),
        origin,
        destination,
        date,
        cabin,
        sort,
        queryTimeMs: Date.now() - t0,
        source:      'd1',
        searchId,
      },
    }

    // ── 4. Store in Cache API ────────────────────────────────────────────────
    const isPopular = POPULAR_PAIRS.has(`${origin}-${destination}`)
    const ttl       = isPopular ? CACHE_TTL_POPULAR : CACHE_TTL_SECONDS
    c.executionCtx?.waitUntil(putInCache(cacheKey, responseBody, ttl))

    return c.json(responseBody)
  } catch (err: any) {
    console.error('[search-flights] D1 error:', err)
    return c.json({ success: false, error: 'Search failed', details: err.message }, 500)
  }
})

// ─── POST /api/search-flights/ingest  (manual trigger for admins / testing) ──

searchFlightsRouter.post('/ingest', async (c) => {
  // Lightweight auth check – require Authorization header with admin token
  const authHeader = c.req.header('Authorization') || ''
  const token      = authHeader.replace('Bearer ', '')

  // Allow if JWT_SECRET matches (simple internal key check)
  if (!token || token !== c.env.JWT_SECRET) {
    return c.json({ success: false, error: 'Unauthorized' }, 401)
  }

  try {
    const body = await c.req.json().catch(() => ({}))
    const maxRoutes = body.maxRoutes ? parseInt(body.maxRoutes) : 3  // default 3 routes per manual call
    const result = await runIngestion(
      { DB: c.env.DB, R2: (c.env as any).R2, AVIATIONSTACK_API_KEY: (c.env as any).AVIATIONSTACK_API_KEY },
      'manual',
      maxRoutes,
    )
    return c.json({ success: true, data: result })
  } catch (err: any) {
    return c.json({ success: false, error: err.message }, 500)
  }
})

// ─── GET /api/search-flights/routes  (list popular routes) ───────────────────

searchFlightsRouter.get('/routes', async (c) => {
  try {
    const rows = await c.env.DB
      .prepare(`
        SELECT r.id, r.origin_iata, r.destination_iata, r.origin_city, r.destination_city,
               r.is_popular, r.avg_duration_mins,
               MIN(fd.price) AS min_price, MAX(fd.deal_score) AS top_score,
               COUNT(fd.id)  AS deal_count
        FROM routes r
        LEFT JOIN flight_deals fd ON fd.route_id = r.id
          AND fd.expires_at > datetime('now')
        WHERE r.is_popular = 1
        GROUP BY r.id
        ORDER BY deal_count DESC, min_price ASC
        LIMIT 30
      `)
      .all()

    return c.json({ success: true, data: rows.results })
  } catch (err: any) {
    return c.json({ success: false, error: err.message }, 500)
  }
})

// ─── GET /api/search-flights/ingestion-runs  (audit log) ─────────────────────

searchFlightsRouter.get('/ingestion-runs', async (c) => {
  try {
    const rows = await c.env.DB
      .prepare(`
        SELECT id, run_type, status, routes_fetched, flights_upserted,
               api_calls_made, api_errors, r2_key, error_message,
               started_at, finished_at, duration_ms
        FROM ingestion_runs
        ORDER BY started_at DESC
        LIMIT 20
      `)
      .all()
    return c.json({ success: true, data: rows.results })
  } catch (err: any) {
    return c.json({ success: false, error: err.message }, 500)
  }
})

export default searchFlightsRouter
