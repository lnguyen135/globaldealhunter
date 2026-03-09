/**
 * AviationStack Ingestion Worker
 * ─────────────────────────────────────────────────────────────────────────────
 * Runs on a Cloudflare Cron Trigger (every 30 or 60 minutes).
 * Responsibilities:
 *   1. Fetch real-time flight data for POPULAR_ROUTES from AviationStack
 *   2. Normalise + deduplicate records
 *   3. Batch-upsert into D1 (flights table)
 *   4. Score deals and upsert into flight_deals
 *   5. Dump raw response JSON to R2 for debugging / historical replay
 *   6. Log the ingestion run in ingestion_runs table
 */

import { v4 as uuidv4 } from 'uuid'
import {
  AviationStackResponse,
  AviationStackFlight,
  NormalisedFlight,
  POPULAR_ROUTES,
  STATUS_MAP,
  estimateDuration,
  computeDealScore,
} from './aviationstack'

// ─── Types ───────────────────────────────────────────────────────────────────

interface IngestionEnv {
  DB: D1Database
  R2: R2Bucket
  AVIATIONSTACK_API_KEY: string
  AVIATIONSTACK_BASE_URL?: string   // default: https://api.aviationstack.com/v1
}

interface RouteRow {
  id: number
  origin_iata: string
  destination_iata: string
}

// ─── Constants ───────────────────────────────────────────────────────────────

const BASE_URL = 'https://api.aviationstack.com/v1'
const MAX_PER_PAGE = 100            // AviationStack max page size
const REQUEST_DELAY_MS = 300        // stay well within rate limits (free=500 req/mo, paid=higher)
const MAX_RETRIES = 2
const DEAL_EXPIRY_HOURS = 6         // deals older than this are stale
const MAX_ROUTES_PER_RUN = 5        // CF Workers have 30s CPU limit; process 5 routes per cron tick

// ─── AviationStack Fetch (with retry + rate-limit guard) ──────────────────────

async function fetchFlights(
  apiKey: string,
  origin: string,
  destination: string,
  _date: string,   // kept for signature compat; free plan doesn't support flight_date filter
  offset = 0,
): Promise<AviationStackResponse> {
  const url = new URL(`${BASE_URL}/flights`)
  url.searchParams.set('access_key', apiKey)
  url.searchParams.set('dep_iata', origin)
  url.searchParams.set('arr_iata', destination)
  // NOTE: flight_date is a paid-plan feature — omitted for free tier.
  // The cron will ingest today's live/scheduled flights regardless.
  url.searchParams.set('limit', String(MAX_PER_PAGE))
  url.searchParams.set('offset', String(offset))

  let lastErr: Error | null = null
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url.toString(), {
        headers: { 'User-Agent': 'GlobalDealHunter/1.0' },
      })

      if (res.status === 429) {
        // Rate limited – back off exponentially
        const wait = attempt * 5_000
        console.warn(`[AviationStack] Rate limited on ${origin}→${destination}, waiting ${wait}ms`)
        await sleep(wait)
        continue
      }

      if (!res.ok) {
        const body = await res.text()
        throw new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`)
      }

      const json = await res.json<AviationStackResponse>()
      if ((json as any).error) {
        const msg = (json as any).error?.info || JSON.stringify((json as any).error)
        throw new Error(`AviationStack API error: ${msg}`)
      }

      return json
    } catch (err: any) {
      lastErr = err
      if (attempt < MAX_RETRIES) {
        const wait = attempt * 2_000
        console.warn(`[AviationStack] Attempt ${attempt} failed (${err.message}), retrying in ${wait}ms`)
        await sleep(wait)
      }
    }
  }
  throw lastErr ?? new Error('Unknown fetch error')
}

// ─── Normalise a single AviationStack flight ─────────────────────────────────

function normalise(f: AviationStackFlight, routeId: number | null): NormalisedFlight {
  const origin = f.departure.iata?.toUpperCase() || ''
  const dest   = f.arrival.iata?.toUpperCase()   || ''
  const depTime = f.departure.scheduled || f.departure.estimated || ''
  const arrTime = f.arrival.scheduled   || f.arrival.estimated   || null

  // Duration from scheduled times
  let duration: number | null = null
  if (depTime && arrTime) {
    const diff = (new Date(arrTime).getTime() - new Date(depTime).getTime()) / 60_000
    duration = diff > 0 ? Math.round(diff) : null
  }
  if (!duration) duration = estimateDuration(origin, dest)

  const rawPayload = JSON.stringify({
    status:    f.flight_status,
    dep_delay: f.departure.delay,
    arr_delay: f.arrival.delay,
    aircraft:  f.aircraft?.iata || null,
    live:      f.live ? { lat: f.live.latitude, lon: f.live.longitude, alt: f.live.altitude } : null,
  })

  return {
    id:               `${f.flight.iata || f.flight.icao}-${depTime.slice(0, 10)}`,
    flight_number:    f.flight.iata || f.flight.number || '',
    airline_iata:     f.airline.iata?.toUpperCase() || '',
    airline_name:     f.airline.name || '',
    route_id:         routeId,
    origin_iata:      origin,
    destination_iata: dest,
    departure_time:   depTime,
    arrival_time:     arrTime,
    duration_mins:    duration,
    status:           STATUS_MAP[f.flight_status] ?? 'unknown',
    terminal_dep:     f.departure.terminal || null,
    terminal_arr:     f.arrival.terminal   || null,
    gate_dep:         f.departure.gate     || null,
    aircraft_type:    f.aircraft?.iata      || null,
    aircraft_reg:     f.aircraft?.registration || null,
    is_codeshare:     f.flight.codeshared ? 1 : 0,
    raw_payload:      rawPayload,
  }
}

// ─── Batch upsert flights into D1 ────────────────────────────────────────────

async function batchUpsertFlights(
  db: D1Database,
  flights: NormalisedFlight[],
): Promise<{ upserted: number; skipped: number }> {
  if (flights.length === 0) return { upserted: 0, skipped: 0 }

  const now = new Date().toISOString()
  let upserted = 0
  let skipped  = 0

  // Insert missing airlines first (upsert-safe)
  const uniqueAirlines = [...new Set(flights.map(f => f.airline_iata).filter(Boolean))]
  const airlineStmts = uniqueAirlines.map(iata => {
    const name = flights.find(f => f.airline_iata === iata)?.airline_name || iata
    return db.prepare(`
      INSERT OR IGNORE INTO airlines (iata_code, airline_name) VALUES (?, ?)
    `).bind(iata, name)
  })
  if (airlineStmts.length > 0) {
    try { await db.batch(airlineStmts) } catch (e) { /* ignore */ }
  }

  // Insert missing airports (origin + destination)
  const uniqueAirports = [...new Set([
    ...flights.map(f => f.origin_iata),
    ...flights.map(f => f.destination_iata),
  ].filter(Boolean))]
  const airportStmts = uniqueAirports.map(iata =>
    db.prepare(`
      INSERT OR IGNORE INTO airports (iata_code, name, city, country) VALUES (?, ?, ?, ?)
    `).bind(iata, iata, iata, 'Unknown')
  )
  if (airportStmts.length > 0) {
    try { await db.batch(airportStmts) } catch (e) { /* ignore */ }
  }

  // D1 supports up to ~100 statements per batch; chunk to be safe
  const CHUNK = 50
  for (let i = 0; i < flights.length; i += CHUNK) {
    const chunk = flights.slice(i, i + CHUNK)
    const stmts = chunk.map(f =>
      db.prepare(`
        INSERT INTO flights (
          id, flight_number, airline_iata, airline_name, route_id,
          origin_iata, destination_iata, departure_time, arrival_time,
          duration_mins, status, terminal_dep, terminal_arr, gate_dep,
          aircraft_type, aircraft_reg, is_codeshare, raw_payload,
          ingested_at, last_updated
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET
          status       = excluded.status,
          arrival_time = excluded.arrival_time,
          terminal_dep = excluded.terminal_dep,
          terminal_arr = excluded.terminal_arr,
          gate_dep     = excluded.gate_dep,
          raw_payload  = excluded.raw_payload,
          last_updated = excluded.last_updated
      `).bind(
        f.id, f.flight_number, f.airline_iata, f.airline_name, f.route_id,
        f.origin_iata, f.destination_iata, f.departure_time, f.arrival_time,
        f.duration_mins, f.status, f.terminal_dep, f.terminal_arr, f.gate_dep,
        f.aircraft_type, f.aircraft_reg, f.is_codeshare, f.raw_payload,
        now, now,
      )
    )
    try {
      await db.batch(stmts)
      upserted += chunk.length
    } catch (err: any) {
      console.error('[D1] Batch upsert error:', err.message)
      // Try inserting one by one to salvage what we can
      for (const stmt of stmts) {
        try {
          await stmt.run()
          upserted++
        } catch {
          skipped++
        }
      }
    }
  }
  return { upserted, skipped }
}

// ─── Synthesise & upsert flight deals ────────────────────────────────────────

async function upsertDeals(
  db: D1Database,
  flights: NormalisedFlight[],
  routeId: number,
): Promise<void> {
  if (flights.length === 0) return

  // Build a simple mock-price (AviationStack free plan has no pricing).
  // Replace this with a real pricing source when available.
  const basePrices: Record<string, number> = {
    'JFK-LAX':300,'LAX-JFK':290,'JFK-LHR':550,'LHR-JFK':530,
    'JFK-CDG':580,'CDG-JFK':560,'LAX-LHR':720,'LHR-LAX':700,
    'JFK-MIA':180,'MIA-JFK':175,'LAX-SFO':80,'SFO-LAX':80,
    'ORD-LAX':250,'LAX-ORD':245,'DXB-LHR':450,'LHR-DXB':460,
    'JFK-NRT':900,'NRT-JFK':870,'LAX-NRT':780,'NRT-LAX':760,
  }

  const origin = flights[0].origin_iata
  const dest   = flights[0].destination_iata
  const base   = basePrices[`${origin}-${dest}`] || 500
  const avgPrice = base

  const now     = new Date()
  const expires = new Date(now.getTime() + DEAL_EXPIRY_HOURS * 3_600_000).toISOString()

  const stmts = flights
    .filter(f => f.status !== 'cancelled')
    .map(f => {
      // Pseudo-random price variance ±30 % based on flight id hash
      const hash = f.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0)
      const variance = 0.7 + (hash % 60) / 100   // 0.70 – 1.30
      const price    = Math.round(base * variance)
      const score    = computeDealScore(price, avgPrice)
      const dealId   = uuidv4()

      return db.prepare(`
        INSERT INTO flight_deals (
          id, route_id, airline_iata, flight_id,
          origin_iata, destination_iata, departure_date,
          price, currency, cabin_class,
          deal_score, is_best_deal, affiliate_url, source,
          discovered_at, expires_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT DO NOTHING
      `).bind(
        dealId, routeId, f.airline_iata, f.id,
        f.origin_iata, f.destination_iata,
        (f.departure_time || '').slice(0, 10),
        price, 'USD', 'economy',
        score, score >= 8 ? 1 : 0,
        `https://www.aviasales.com/?origin=${f.origin_iata}&destination=${f.destination_iata}&depart_date=${(f.departure_time || '').slice(0, 10)}&adults=1`,
        'aviationstack',
        now.toISOString(), expires,
      )
    })

  const CHUNK = 50
  for (let i = 0; i < stmts.length; i += CHUNK) {
    try {
      await db.batch(stmts.slice(i, i + CHUNK))
    } catch (err: any) {
      console.error('[D1] Deals batch error:', err.message)
    }
  }
}

// ─── Save raw dump to R2 ─────────────────────────────────────────────────────

async function saveRawToR2(
  r2: R2Bucket,
  runId: string,
  allRaw: Record<string, AviationStackResponse>,
): Promise<string> {
  const now  = new Date()
  const date = now.toISOString().slice(0, 10)
  const hour = String(now.getUTCHours()).padStart(2, '0')
  const key  = `aviationstack/raw/${date}/${hour}-${runId}.json`

  const payload = JSON.stringify({
    ingestion_run_id: runId,
    fetched_at: now.toISOString(),
    routes: allRaw,
  })

  await r2.put(key, payload, {
    httpMetadata: { contentType: 'application/json' },
    customMetadata: { run_id: runId, fetched_at: now.toISOString() },
  })

  console.log(`[R2] Saved raw dump → ${key}`)
  return key
}

// ─── Lookup / create route id ────────────────────────────────────────────────

async function getRouteId(db: D1Database, origin: string, dest: string): Promise<number | null> {
  const row = await db
    .prepare('SELECT id FROM routes WHERE origin_iata=? AND destination_iata=?')
    .bind(origin, dest)
    .first<RouteRow>()
  return row?.id ?? null
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms))
}

// ─── Main scheduled handler ───────────────────────────────────────────────────

export async function runIngestion(env: IngestionEnv, runType: 'scheduled' | 'manual' = 'scheduled', maxRoutes?: number): Promise<{
  run_id: string
  status: string
  flights_upserted: number
  flights_skipped: number
  api_calls: number
  api_errors: number
  r2_key: string | null
  duration_ms: number
}> {
  const runId    = uuidv4()
  const startMs  = Date.now()
  const today    = new Date().toISOString().slice(0, 10)

  let flightsUpserted = 0
  let flightsSkipped  = 0
  let apiCalls        = 0
  let apiErrors       = 0
  let r2Key: string | null = null
  let firstError: string | null = null
  const allRaw: Record<string, AviationStackResponse> = {}

  // Log run start
  await env.DB.prepare(`
    INSERT INTO ingestion_runs (id, run_type, status, started_at)
    VALUES (?, ?, 'running', ?)
  `).bind(runId, runType, new Date().toISOString()).run()

  console.log(`[Ingestion] Run ${runId} started (${POPULAR_ROUTES.length} routes, date=${today})`)

  // Limit routes per run to stay within CF Worker CPU limits
  const routesToProcess = POPULAR_ROUTES.slice(0, maxRoutes ?? MAX_ROUTES_PER_RUN)

  for (const route of routesToProcess) {
    const { origin, destination } = route
    try {
      await sleep(REQUEST_DELAY_MS)   // rate-limit guard between requests
      apiCalls++

      const data = await fetchFlights(env.AVIATIONSTACK_API_KEY, origin, destination, today)
      allRaw[`${origin}-${destination}`] = data

      if (!data.data || data.data.length === 0) {
        console.log(`[Ingestion] No flights for ${origin}→${destination}`)
        continue
      }

      const routeId = await getRouteId(env.DB, origin, destination)
      const normalised = data.data
        .filter(f => f.departure.iata && f.arrival.iata)
        .map(f => normalise(f, routeId))

      // Deduplicate within this batch by flight id
      const unique = Array.from(new Map(normalised.map(f => [f.id, f])).values())

      const { upserted, skipped } = await batchUpsertFlights(env.DB, unique)
      flightsUpserted += upserted
      flightsSkipped  += skipped

      if (routeId) {
        await upsertDeals(env.DB, unique, routeId)
      }

      console.log(`[Ingestion] ${origin}→${destination}: ${unique.length} flights (upserted=${upserted}, skipped=${skipped})`)
    } catch (err: any) {
      apiErrors++
      if (!firstError) firstError = `${origin}→${destination}: ${err.message}`
      console.error(`[Ingestion] Error on ${origin}→${destination}: ${err.message}`)
    }
  }

  // Save raw dump to R2
  if (env.R2 && Object.keys(allRaw).length > 0) {
    try {
      r2Key = await saveRawToR2(env.R2, runId, allRaw)
    } catch (err: any) {
      console.error('[R2] Failed to save raw dump:', err.message)
    }
  }

  const durationMs = Date.now() - startMs
  const finalStatus = apiErrors > 0 && flightsUpserted === 0 ? 'failed'
    : apiErrors > 0 ? 'partial'
    : 'completed'

  // Update ingestion_runs
  await env.DB.prepare(`
    UPDATE ingestion_runs SET
      status           = ?,
      routes_fetched   = ?,
      flights_upserted = ?,
      flights_skipped  = ?,
      api_calls_made   = ?,
      api_errors       = ?,
      r2_key           = ?,
      error_message    = ?,
      finished_at      = ?,
      duration_ms      = ?
    WHERE id = ?
  `).bind(
    finalStatus, routesToProcess.length, flightsUpserted, flightsSkipped,
    apiCalls, apiErrors, r2Key, firstError, new Date().toISOString(), durationMs, runId,
  ).run()

  console.log(`[Ingestion] Run ${runId} ${finalStatus} in ${durationMs}ms | flights=${flightsUpserted} errors=${apiErrors}`)

  return {
    run_id: runId,
    status: finalStatus,
    flights_upserted: flightsUpserted,
    flights_skipped:  flightsSkipped,
    api_calls:        apiCalls,
    api_errors:       apiErrors,
    r2_key:           r2Key,
    duration_ms:      durationMs,
  }
}
