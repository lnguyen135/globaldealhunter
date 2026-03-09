export interface User {
  id: string
  email: string
  name: string
  password_hash?: string
  avatar?: string
  role: 'user' | 'admin'
  oauth_provider?: string
  oauth_id?: string
  email_verified: number
  is_active: number
  created_at: string
  updated_at: string
}

export interface Session {
  id: string
  user_id: string
  token: string
  expires_at: string
  ip_address?: string
  user_agent?: string
  created_at: string
}

export interface SavedTrip {
  id: string
  user_id: string
  title: string
  trip_type: 'flight' | 'hotel' | 'resort' | 'cruise' | 'package' | 'car'
  trip_data: string
  price?: number
  currency: string
  notes?: string
  is_booked: number
  created_at: string
  updated_at: string
}

export interface Booking {
  id: string
  user_id: string
  booking_type: 'flight' | 'hotel' | 'resort' | 'cruise' | 'package' | 'car'
  booking_ref?: string
  affiliate_url?: string
  trip_data: string
  amount: number
  currency: string
  commission_amount: number
  commission_rate: number
  payment_intent_id?: string
  payment_status: 'pending' | 'processing' | 'completed' | 'failed' | 'refunded'
  booking_status: 'pending' | 'confirmed' | 'cancelled' | 'completed'
  provider?: string
  notes?: string
  created_at: string
  updated_at: string
}

export interface ApiUsage {
  id: string
  api_name: string
  endpoint: string
  user_id?: string
  response_time_ms?: number
  status_code?: number
  error_message?: string
  created_at: string
}

export interface SearchCache {
  id: string
  cache_key: string
  data: string
  expires_at: string
  created_at: string
}

// Travel API Types
export interface FlightSearchParams {
  origin: string
  destination: string
  departDate: string
  returnDate?: string
  adults: number
  children?: number
  infants?: number
  cabinClass?: 'economy' | 'premium_economy' | 'business' | 'first'
  currency?: string
  nonStop?: boolean
}

export interface HotelSearchParams {
  destination: string
  checkIn: string
  checkOut: string
  adults: number
  children?: number
  rooms?: number
  currency?: string
  radius?: number
  amenities?: string[]
  ratings?: number[]
}

export interface CarRentalSearchParams {
  pickupLocation: string
  dropoffLocation?: string
  pickupDate: string
  pickupTime: string
  dropoffDate: string
  dropoffTime: string
  driverAge?: number
  currency?: string
}

export interface CruiseSearchParams {
  destination?: string
  departurePort?: string
  departDate?: string
  duration?: string
  adults?: number
  children?: number
  currency?: string
}

export interface VacationPackageParams {
  origin: string
  destination: string
  departDate: string
  returnDate: string
  adults: number
  children?: number
  currency?: string
}

// Flight result types
export interface FlightResult {
  id: string
  provider: string
  providerIcon?: string
  origin: string
  destination: string
  departTime: string
  arrivalTime: string
  duration: string
  stops: number
  stopDetails?: string[]
  airline: string
  airlineCode: string
  flightNumber: string
  aircraft?: string
  cabinClass: string
  price: number
  currency: string
  baggage?: string
  refundable?: boolean
  affiliateUrl: string
  deepLink?: string
  score?: number
  isDeepLink?: boolean
  legs?: FlightLeg[]
}

export interface FlightLeg {
  departTime: string
  arrivalTime: string
  origin: string
  destination: string
  duration: string
  airline: string
  flightNumber: string
  aircraft?: string
  stops: number
}

// Hotel result types
export interface HotelResult {
  id: string
  provider: string
  name: string
  address: string
  city: string
  country: string
  latitude?: number
  longitude?: number
  starRating: number
  guestRating?: number
  reviewCount?: number
  description?: string
  image?: string
  images?: string[]
  amenities: string[]
  pricePerNight: number
  totalPrice: number
  currency: string
  checkIn: string
  checkOut: string
  nights: number
  cancellationPolicy?: string
  affiliateUrl: string
  refundable?: boolean
  score?: number
}

// Car rental result types
export interface CarRentalResult {
  id: string
  provider: string
  carName: string
  carCategory: string
  carType: string
  transmission: string
  seats: number
  bags: number
  doors: number
  fuelType?: string
  airConditioning: boolean
  image?: string
  pickupLocation: string
  dropoffLocation: string
  pickupDate: string
  dropoffDate: string
  totalDays: number
  pricePerDay: number
  totalPrice: number
  currency: string
  features: string[]
  affiliateUrl: string
  freeCancel?: boolean
  score?: number
}

// Cruise result types
export interface CruiseResult {
  id: string
  provider: string
  shipName: string
  cruiseLine: string
  destination: string
  duration: number
  departurePort: string
  departDate: string
  returnDate: string
  itinerary: string[]
  cabinType: string
  amenities: string[]
  image?: string
  images?: string[]
  pricePerPerson: number
  totalPrice: number
  currency: string
  affiliateUrl: string
  guestRating?: number
  reviewCount?: number
  score?: number
}

// Vacation package types
export interface VacationPackageResult {
  id: string
  provider: string
  title: string
  destination: string
  origin: string
  departDate: string
  returnDate: string
  duration: number
  adults: number
  includes: string[]
  description?: string
  image?: string
  images?: string[]
  flight?: Partial<FlightResult>
  hotel?: Partial<HotelResult>
  totalPrice: number
  pricePerPerson: number
  currency: string
  affiliateUrl: string
  score?: number
  savings?: number
}

export interface SearchResponse<T> {
  success: boolean
  data: T[]
  meta: {
    total: number
    page: number
    perPage: number
    providers: string[]
    searchId: string
    cachedAt?: string
  }
  errors?: string[]
}

export interface JWTPayload {
  sub: string
  email: string
  name: string
  role: string
  iat: number
  exp: number
}

export type Bindings = {
  DB: D1Database
  R2: R2Bucket
  JWT_SECRET: string
  // ── AviationStack ──────────────────────────────────────
  AVIATIONSTACK_API_KEY: string
  AVIATIONSTACK_BASE_URL: string
  // ── Other travel APIs ─────────────────────────────────
  AMADEUS_API_KEY: string
  AMADEUS_API_SECRET: string
  AMADEUS_BASE_URL: string
  TRAVELPAYOUTS_TOKEN: string
  BOOKING_COM_AFFILIATE_ID: string
  SKYSCANNER_API_KEY: string
  GOOGLE_PLACES_API_KEY: string
  GOOGLE_CLIENT_ID: string
  GOOGLE_CLIENT_SECRET: string
  STRIPE_SECRET_KEY: string
  STRIPE_WEBHOOK_SECRET: string
  APP_URL: string
  ENVIRONMENT: string
}

export interface AppEnv {
  Bindings: Bindings
  Variables: {
    user?: User
    jwtPayload?: JWTPayload
    requestId?: string
  }
}
