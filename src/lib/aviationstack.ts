// AviationStack API types and shared constants

export interface AviationStackFlight {
  flight_date: string
  flight_status: string
  departure: {
    airport: string
    timezone: string
    iata: string
    icao: string
    terminal: string | null
    gate: string | null
    delay: number | null
    scheduled: string
    estimated: string
    actual: string | null
    estimated_runway: string | null
    actual_runway: string | null
  }
  arrival: {
    airport: string
    timezone: string
    iata: string
    icao: string
    terminal: string | null
    gate: string | null
    baggage: string | null
    delay: number | null
    scheduled: string
    estimated: string
    actual: string | null
    estimated_runway: string | null
    actual_runway: string | null
  }
  airline: {
    name: string
    iata: string
    icao: string
  }
  flight: {
    number: string
    iata: string
    icao: string
    codeshared: {
      airline_name: string
      airline_iata: string
      airline_icao: string
      flight_number: string
      flight_iata: string
      flight_icao: string
    } | null
  }
  aircraft: {
    registration: string | null
    iata: string | null
    icao: string | null
    icao24: string | null
  } | null
  live: {
    updated: string
    latitude: number
    longitude: number
    altitude: number
    direction: number
    speed_horizontal: number
    speed_vertical: number
    is_ground: boolean
  } | null
}

export interface AviationStackResponse {
  pagination: {
    limit: number
    offset: number
    count: number
    total: number
  }
  data: AviationStackFlight[]
}

// Normalised internal flight row
export interface NormalisedFlight {
  id: string
  flight_number: string
  airline_iata: string
  airline_name: string
  route_id: number | null
  origin_iata: string
  destination_iata: string
  departure_time: string
  arrival_time: string | null
  duration_mins: number | null
  status: string
  terminal_dep: string | null
  terminal_arr: string | null
  gate_dep: string | null
  aircraft_type: string | null
  aircraft_reg: string | null
  is_codeshare: number
  raw_payload: string
}

// ─────────────────────────────────────────────
// POPULAR ROUTES to ingest every cron cycle
// ─────────────────────────────────────────────
export const POPULAR_ROUTES: Array<{ origin: string; destination: string }> = [
  { origin: 'JFK', destination: 'LAX' },
  { origin: 'LAX', destination: 'JFK' },
  { origin: 'JFK', destination: 'LHR' },
  { origin: 'LHR', destination: 'JFK' },
  { origin: 'JFK', destination: 'CDG' },
  { origin: 'CDG', destination: 'JFK' },
  { origin: 'LAX', destination: 'LHR' },
  { origin: 'LHR', destination: 'LAX' },
  { origin: 'JFK', destination: 'MIA' },
  { origin: 'MIA', destination: 'JFK' },
  { origin: 'LAX', destination: 'SFO' },
  { origin: 'SFO', destination: 'LAX' },
  { origin: 'ORD', destination: 'LAX' },
  { origin: 'LAX', destination: 'ORD' },
  { origin: 'DXB', destination: 'LHR' },
  { origin: 'LHR', destination: 'DXB' },
  { origin: 'JFK', destination: 'NRT' },
  { origin: 'NRT', destination: 'JFK' },
  { origin: 'LAX', destination: 'NRT' },
  { origin: 'NRT', destination: 'LAX' },
]

// AviationStack status → our normalised status
export const STATUS_MAP: Record<string, string> = {
  scheduled:  'scheduled',
  active:     'active',
  landed:     'landed',
  cancelled:  'cancelled',
  diverted:   'diverted',
  incident:   'incident',
}

// Estimate flight duration between two airports (very rough – used only when API omits it)
const APPROX_DURATIONS: Record<string, number> = {
  'JFK-LAX': 330, 'LAX-JFK': 330,
  'JFK-LHR': 420, 'LHR-JFK': 390,
  'JFK-CDG': 430, 'CDG-JFK': 400,
  'LAX-LHR': 600, 'LHR-LAX': 570,
  'DXB-LHR': 420, 'LHR-DXB': 430,
  'JFK-NRT': 820, 'NRT-JFK': 780,
  'LAX-NRT': 680, 'NRT-LAX': 650,
}

export function estimateDuration(origin: string, dest: string): number | null {
  return APPROX_DURATIONS[`${origin}-${dest}`] ?? null
}

// Compute a simple deal score (0–10) based on price relative to route average
export function computeDealScore(price: number, avgPrice: number): number {
  if (avgPrice <= 0) return 5
  const ratio = price / avgPrice
  if (ratio < 0.5)  return 10
  if (ratio < 0.65) return 9
  if (ratio < 0.75) return 8
  if (ratio < 0.85) return 7
  if (ratio < 0.95) return 6
  if (ratio < 1.05) return 5
  if (ratio < 1.2)  return 4
  if (ratio < 1.4)  return 3
  if (ratio < 1.6)  return 2
  return 1
}
