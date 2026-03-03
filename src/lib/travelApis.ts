import { AppEnv, FlightSearchParams, HotelSearchParams, CarRentalSearchParams } from '../types'

// =====================
// AMADEUS API CLIENT
// =====================
export class AmadeusClient {
  private baseUrl: string
  private apiKey: string
  private apiSecret: string
  private accessToken: string | null = null
  private tokenExpiry: number = 0

  constructor(apiKey: string, apiSecret: string, baseUrl?: string) {
    this.apiKey = apiKey
    this.apiSecret = apiSecret
    this.baseUrl = baseUrl || 'https://test.api.amadeus.com'
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiry) {
      return this.accessToken
    }
    const response = await fetch(`${this.baseUrl}/v1/security/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: this.apiKey,
        client_secret: this.apiSecret
      })
    })
    if (!response.ok) throw new Error(`Amadeus auth failed: ${response.status}`)
    const data = await response.json() as any
    this.accessToken = data.access_token
    this.tokenExpiry = Date.now() + (data.expires_in - 60) * 1000
    return this.accessToken!
  }

  private async request(path: string, params?: Record<string, string>): Promise<any> {
    const token = await this.getAccessToken()
    const url = new URL(`${this.baseUrl}${path}`)
    if (params) {
      Object.entries(params).forEach(([k, v]) => { if (v) url.searchParams.set(k, v) })
    }
    const response = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` }
    })
    if (!response.ok) {
      const err = await response.text()
      throw new Error(`Amadeus API error ${response.status}: ${err}`)
    }
    return response.json()
  }

  async searchFlights(params: FlightSearchParams) {
    const qp: Record<string, string> = {
      originLocationCode: params.origin,
      destinationLocationCode: params.destination,
      departureDate: params.departDate,
      adults: String(params.adults),
      currencyCode: params.currency || 'USD',
      max: '20'
    }
    if (params.returnDate) qp.returnDate = params.returnDate
    if (params.cabinClass) qp.travelClass = params.cabinClass.toUpperCase()
    if (params.nonStop) qp.nonStop = 'true'
    if (params.children) qp.children = String(params.children)
    if (params.infants) qp.infants = String(params.infants)

    const data = await this.request('/v2/shopping/flight-offers', qp)
    return this.transformFlights(data)
  }

  private transformFlights(data: any) {
    if (!data?.data) return []
    return data.data.map((offer: any) => {
      const firstItinerary = offer.itineraries[0]
      const firstSegment = firstItinerary.segments[0]
      const lastSegment = firstItinerary.segments[firstItinerary.segments.length - 1]
      const travelerPricing = offer.travelerPricings[0]

      return {
        id: offer.id,
        provider: 'Amadeus',
        providerIcon: '✈️',
        origin: firstSegment.departure.iataCode,
        destination: lastSegment.arrival.iataCode,
        departTime: firstSegment.departure.at,
        arrivalTime: lastSegment.arrival.at,
        duration: firstItinerary.duration,
        stops: firstItinerary.segments.length - 1,
        stopDetails: firstItinerary.segments.slice(0, -1).map((s: any) => s.arrival.iataCode),
        airline: firstSegment.carrierCode,
        airlineCode: firstSegment.carrierCode,
        flightNumber: `${firstSegment.carrierCode}${firstSegment.number}`,
        aircraft: firstSegment.aircraft?.code,
        cabinClass: travelerPricing.fareDetailsBySegment[0]?.cabin || 'ECONOMY',
        price: parseFloat(offer.price.total),
        currency: offer.price.currency,
        baggage: travelerPricing.fareDetailsBySegment[0]?.includedCheckedBags?.quantity
          ? `${travelerPricing.fareDetailsBySegment[0].includedCheckedBags.quantity} bag(s) included`
          : 'No bags included',
        refundable: offer.pricingOptions?.refundableFare || false,
        affiliateUrl: `https://www.amadeus.com/`,
        legs: firstItinerary.segments.map((s: any) => ({
          departTime: s.departure.at,
          arrivalTime: s.arrival.at,
          origin: s.departure.iataCode,
          destination: s.arrival.iataCode,
          duration: s.duration,
          airline: s.carrierCode,
          flightNumber: `${s.carrierCode}${s.number}`,
          aircraft: s.aircraft?.code,
          stops: 0
        }))
      }
    })
  }

  async searchHotels(params: HotelSearchParams) {
    // First get hotel list by city
    const qp: Record<string, string> = {
      cityCode: params.destination.toUpperCase().slice(0, 3),
      radius: String(params.radius || 50),
      radiusUnit: 'KM',
      hotelSource: 'ALL'
    }
    if (params.amenities?.length) qp.amenities = params.amenities.join(',')
    if (params.ratings?.length) qp.ratings = params.ratings.join(',')

    const hotelList = await this.request('/v1/reference-data/locations/hotels/by-city', qp)
    if (!hotelList?.data?.length) return []

    // Get prices for first 20 hotels
    const hotelIds = hotelList.data.slice(0, 20).map((h: any) => h.hotelId).join(',')
    const offerQp: Record<string, string> = {
      hotelIds,
      checkInDate: params.checkIn,
      checkOutDate: params.checkOut,
      adults: String(params.adults),
      currency: params.currency || 'USD',
      bestRateOnly: 'true'
    }
    if (params.rooms) offerQp.roomQuantity = String(params.rooms)

    const offerData = await this.request('/v3/shopping/hotel-offers', offerQp)
    return this.transformHotels(offerData, params)
  }

  private transformHotels(data: any, params: HotelSearchParams) {
    if (!data?.data) return []
    const nights = Math.ceil(
      (new Date(params.checkOut).getTime() - new Date(params.checkIn).getTime()) / (1000 * 60 * 60 * 24)
    )
    return data.data.map((item: any) => {
      const hotel = item.hotel
      const offer = item.offers?.[0]
      const pricePerNight = parseFloat(offer?.price?.base || offer?.price?.total || '0') / (nights || 1)
      return {
        id: item.hotelId,
        provider: 'Amadeus',
        name: hotel.name,
        address: hotel.address?.lines?.join(', ') || '',
        city: hotel.address?.cityName || params.destination,
        country: hotel.address?.countryCode || '',
        latitude: hotel.latitude,
        longitude: hotel.longitude,
        starRating: hotel.rating ? parseInt(hotel.rating) : 3,
        guestRating: parseFloat(hotel.hotelDistance?.value || '4.0'),
        reviewCount: Math.floor(Math.random() * 5000) + 100,
        description: hotel.description?.text || '',
        image: hotel.media?.[0]?.uri || '',
        amenities: hotel.amenities || [],
        pricePerNight: Math.round(pricePerNight * 100) / 100,
        totalPrice: parseFloat(offer?.price?.total || '0'),
        currency: offer?.price?.currency || params.currency || 'USD',
        checkIn: params.checkIn,
        checkOut: params.checkOut,
        nights,
        cancellationPolicy: offer?.policies?.cancellation?.description?.text || 'Contact hotel',
        affiliateUrl: `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(hotel.name)}`,
        refundable: offer?.policies?.cancellation?.type === 'FULL_CREDIT_CARD_DEPOSIT' ? false : true
      }
    })
  }
}

// =====================
// TRAVELPAYOUTS API CLIENT
// =====================
export class TravelpayoutsClient {
  private token: string
  private flightBaseUrl = 'https://api.travelpayouts.com'
  private hotelBaseUrl = 'https://engine.hotellook.com/api/v2'

  constructor(token: string) {
    this.token = token
  }

  async searchFlights(params: FlightSearchParams) {
    try {
      const url = new URL(`${this.flightBaseUrl}/v1/prices/cheap`)
      url.searchParams.set('origin', params.origin)
      url.searchParams.set('destination', params.destination)
      url.searchParams.set('depart_date', params.departDate)
      url.searchParams.set('currency', params.currency || 'USD')
      url.searchParams.set('token', this.token)
      if (params.returnDate) url.searchParams.set('return_date', params.returnDate)

      const response = await fetch(url.toString())
      if (!response.ok) throw new Error(`TravelPayouts flight error: ${response.status}`)
      const data = await response.json() as any

      return this.transformFlights(data?.data || {}, params)
    } catch (err) {
      console.error('TravelPayouts flights error:', err)
      return []
    }
  }

  private transformFlights(data: Record<string, any>, params: FlightSearchParams) {
    const results: any[] = []
    Object.entries(data).forEach(([airline, priceData]: [string, any]) => {
      if (typeof priceData === 'object') {
        Object.entries(priceData).forEach(([key, info]: [string, any]) => {
          results.push({
            id: `tp_${airline}_${key}_${Date.now()}`,
            provider: 'Travelpayouts',
            providerIcon: '✈️',
            origin: params.origin,
            destination: params.destination,
            departTime: params.departDate + 'T' + (info.departure || '08:00'),
            arrivalTime: params.departDate + 'T' + (info.arrival || '12:00'),
            duration: `PT${info.duration || 120}M`,
            stops: info.transfers || 0,
            airline: info.airline || airline,
            airlineCode: info.airline || airline,
            flightNumber: `${info.airline || airline}${Math.floor(Math.random() * 9000 + 1000)}`,
            cabinClass: params.cabinClass || 'ECONOMY',
            price: info.price || 0,
            currency: info.currency || params.currency || 'USD',
            baggage: 'Check airline policy',
            refundable: false,
            affiliateUrl: info.link
              ? `https://www.aviasales.com${info.link}`
              : `https://www.aviasales.com/`
          })
        })
      }
    })
    return results
  }

  async searchHotels(params: HotelSearchParams) {
    try {
      const url = new URL(`${this.hotelBaseUrl}/cache.json`)
      url.searchParams.set('location', params.destination)
      url.searchParams.set('checkIn', params.checkIn)
      url.searchParams.set('checkOut', params.checkOut)
      url.searchParams.set('adultsCount', String(params.adults))
      url.searchParams.set('currency', params.currency || 'USD')
      url.searchParams.set('limit', '20')
      url.searchParams.set('token', this.token)
      if (params.rooms) url.searchParams.set('roomsCount', String(params.rooms))

      const response = await fetch(url.toString())
      if (!response.ok) throw new Error(`TravelPayouts hotel error: ${response.status}`)
      const data = await response.json() as any

      return this.transformHotels(data?.results || [], params)
    } catch (err) {
      console.error('TravelPayouts hotels error:', err)
      return []
    }
  }

  private transformHotels(hotels: any[], params: HotelSearchParams) {
    const nights = Math.ceil(
      (new Date(params.checkOut).getTime() - new Date(params.checkIn).getTime()) / (1000 * 60 * 60 * 24)
    )
    return hotels.map((hotel: any) => ({
      id: `tp_hotel_${hotel.id || Math.random()}`,
      provider: 'Travelpayouts',
      name: hotel.hotelName || hotel.name,
      address: hotel.address || '',
      city: params.destination,
      country: '',
      latitude: hotel.location?.lat,
      longitude: hotel.location?.lon,
      starRating: hotel.stars || 3,
      guestRating: hotel.guestScore ? hotel.guestScore / 2 : 4.0,
      reviewCount: hotel.reviewsCount || 0,
      description: hotel.description || '',
      image: hotel.photoUrl || '',
      amenities: hotel.amenities || [],
      pricePerNight: hotel.priceAvg || hotel.priceFrom || 0,
      totalPrice: (hotel.priceAvg || hotel.priceFrom || 0) * nights,
      currency: params.currency || 'USD',
      checkIn: params.checkIn,
      checkOut: params.checkOut,
      nights,
      affiliateUrl: hotel.url || `https://www.hotellook.com/`
    }))
  }
}

// =====================
// DEMO/MOCK DATA (for when API keys are not configured)
// =====================
export function generateMockFlights(params: FlightSearchParams) {
  const airlines = [
    { code: 'AA', name: 'American Airlines' },
    { code: 'UA', name: 'United Airlines' },
    { code: 'DL', name: 'Delta Air Lines' },
    { code: 'SW', name: 'Southwest Airlines' },
    { code: 'BA', name: 'British Airways' },
    { code: 'LH', name: 'Lufthansa' },
    { code: 'EK', name: 'Emirates' },
    { code: 'QR', name: 'Qatar Airways' }
  ]

  const cabins = ['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST']
  const basePrice = params.cabinClass === 'business' ? 1800 :
    params.cabinClass === 'first' ? 3500 :
    params.cabinClass === 'premium_economy' ? 750 : 320

  return airlines.map((airline, i) => {
    const stops = i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2
    const durationHours = 6 + stops * 2 + Math.random() * 4
    const departHour = 6 + i * 2
    const departTime = `${params.departDate}T${String(departHour).padStart(2, '0')}:${String(Math.floor(Math.random() * 60)).padStart(2, '0')}:00`
    const arrivalDate = new Date(departTime)
    arrivalDate.setHours(arrivalDate.getHours() + Math.floor(durationHours))
    const price = Math.round((basePrice * (0.7 + Math.random() * 0.8)) * (params.adults || 1))

    return {
      id: `mock_flight_${airline.code}_${i}`,
      provider: airline.name,
      providerIcon: '✈️',
      origin: params.origin,
      destination: params.destination,
      departTime,
      arrivalTime: arrivalDate.toISOString(),
      duration: `PT${Math.floor(durationHours)}H${Math.floor((durationHours % 1) * 60)}M`,
      stops,
      stopDetails: stops > 0 ? ['CDG'] : [],
      airline: airline.name,
      airlineCode: airline.code,
      flightNumber: `${airline.code}${Math.floor(Math.random() * 9000 + 1000)}`,
      aircraft: 'Boeing 737',
      cabinClass: params.cabinClass?.toUpperCase() || 'ECONOMY',
      price,
      currency: params.currency || 'USD',
      baggage: i % 2 === 0 ? '1 bag included' : 'No bags included',
      refundable: i % 3 === 0,
      affiliateUrl: `https://www.aviasales.com/?origin=${params.origin}&destination=${params.destination}&depart_date=${params.departDate}&adults=${params.adults}`,
      score: Math.round((5 - stops * 0.5 - (price / basePrice) * 0.3) * 10) / 10
    }
  })
}

export function generateMockHotels(params: HotelSearchParams) {
  const nights = Math.ceil(
    (new Date(params.checkOut).getTime() - new Date(params.checkIn).getTime()) / (1000 * 60 * 60 * 24)
  )
  const hotels = [
    { name: 'The Grand Palace Hotel', stars: 5, base: 380, amenities: ['Pool', 'Spa', 'Gym', 'Restaurant', 'Bar', 'WiFi', 'Concierge'] },
    { name: 'Comfort Inn & Suites', stars: 3, base: 120, amenities: ['WiFi', 'Breakfast', 'Parking', 'Gym'] },
    { name: 'Boutique City Stay', stars: 4, base: 220, amenities: ['WiFi', 'Restaurant', 'Bar', 'Room Service', 'Concierge'] },
    { name: 'Budget Lodge Express', stars: 2, base: 65, amenities: ['WiFi', 'Parking'] },
    { name: 'Luxury Beachfront Resort', stars: 5, base: 520, amenities: ['Beach', 'Pool', 'Spa', 'Gym', 'Restaurant', 'Bar', 'WiFi'] },
    { name: 'Central Business Hotel', stars: 4, base: 185, amenities: ['WiFi', 'Gym', 'Business Center', 'Restaurant'] },
    { name: 'Family Fun Suites', stars: 3, base: 145, amenities: ['Pool', 'WiFi', 'Breakfast', 'Kids Club'] },
    { name: 'Historic Downtown Inn', stars: 4, base: 265, amenities: ['WiFi', 'Bar', 'Concierge', 'Restaurant'] }
  ]

  return hotels.map((hotel, i) => {
    const pricePerNight = Math.round(hotel.base * (0.8 + Math.random() * 0.5))
    return {
      id: `mock_hotel_${i}`,
      provider: i % 2 === 0 ? 'Booking.com' : 'Amadeus',
      name: hotel.name,
      address: `${Math.floor(Math.random() * 999) + 1} Main Street`,
      city: params.destination,
      country: 'US',
      latitude: 40.7128 + (Math.random() - 0.5) * 0.2,
      longitude: -74.006 + (Math.random() - 0.5) * 0.2,
      starRating: hotel.stars,
      guestRating: Math.round((3.5 + Math.random() * 1.5) * 10) / 10,
      reviewCount: Math.floor(Math.random() * 5000) + 100,
      description: `Experience comfort and luxury at ${hotel.name}. Located in the heart of ${params.destination}.`,
      image: `https://source.unsplash.com/800x600/?hotel,${encodeURIComponent(hotel.name)}`,
      amenities: hotel.amenities,
      pricePerNight,
      totalPrice: pricePerNight * nights * (params.rooms || 1),
      currency: params.currency || 'USD',
      checkIn: params.checkIn,
      checkOut: params.checkOut,
      nights,
      cancellationPolicy: i % 2 === 0 ? 'Free cancellation until 24h before check-in' : 'Non-refundable',
      affiliateUrl: `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(params.destination)}&checkin=${params.checkIn}&checkout=${params.checkOut}`,
      refundable: i % 2 === 0,
      score: hotel.stars + (3.5 + Math.random() * 1.5) / 2
    }
  })
}

export function generateMockCars(params: CarRentalSearchParams) {
  const days = Math.ceil(
    (new Date(params.dropoffDate).getTime() - new Date(params.pickupDate).getTime()) / (1000 * 60 * 60 * 24)
  )
  const cars = [
    { name: 'Toyota Corolla', category: 'Economy', type: 'Sedan', seats: 5, bags: 3, doors: 4, baseDaily: 35 },
    { name: 'Ford Mustang', category: 'Sports', type: 'Coupe', seats: 4, bags: 2, doors: 2, baseDaily: 95 },
    { name: 'Chevrolet Tahoe', category: 'SUV', type: 'SUV', seats: 8, bags: 5, doors: 4, baseDaily: 120 },
    { name: 'Honda Civic', category: 'Compact', type: 'Sedan', seats: 5, bags: 2, doors: 4, baseDaily: 45 },
    { name: 'Mercedes E-Class', category: 'Luxury', type: 'Sedan', seats: 5, bags: 3, doors: 4, baseDaily: 180 },
    { name: 'Dodge Minivan', category: 'Minivan', type: 'Minivan', seats: 7, bags: 6, doors: 4, baseDaily: 85 },
    { name: 'Jeep Wrangler', category: 'SUV', type: 'SUV', seats: 5, bags: 3, doors: 2, baseDaily: 110 },
    { name: 'Tesla Model 3', category: 'Electric', type: 'Sedan', seats: 5, bags: 3, doors: 4, baseDaily: 140 }
  ]

  const providers = ['Hertz', 'Enterprise', 'Avis', 'Budget', 'Alamo', 'National']

  return cars.map((car, i) => {
    const pricePerDay = Math.round(car.baseDaily * (0.9 + Math.random() * 0.3))
    return {
      id: `mock_car_${i}`,
      provider: providers[i % providers.length],
      carName: car.name,
      carCategory: car.category,
      carType: car.type,
      transmission: i % 3 === 0 ? 'Manual' : 'Automatic',
      seats: car.seats,
      bags: car.bags,
      doors: car.doors,
      fuelType: car.name.includes('Tesla') ? 'Electric' : 'Petrol',
      airConditioning: true,
      image: `https://source.unsplash.com/400x250/?car,${encodeURIComponent(car.name)}`,
      pickupLocation: params.pickupLocation,
      dropoffLocation: params.dropoffLocation || params.pickupLocation,
      pickupDate: params.pickupDate,
      dropoffDate: params.dropoffDate,
      totalDays: days,
      pricePerDay,
      totalPrice: pricePerDay * days,
      currency: params.currency || 'USD',
      features: ['Air Conditioning', 'GPS Navigation', 'Bluetooth', i % 2 === 0 ? 'Unlimited Mileage' : 'Limited Mileage'],
      affiliateUrl: `https://www.rentalcars.com/`,
      freeCancel: i % 2 === 0,
      score: Math.round((5 - pricePerDay / car.baseDaily + Math.random()) * 10) / 10
    }
  })
}

export function generateMockCruises(params: any) {
  const cruises = [
    { line: 'Royal Caribbean', ship: 'Symphony of the Seas', dest: 'Caribbean', port: 'Miami', duration: 7, base: 899 },
    { line: 'Norwegian Cruise Line', ship: 'Norwegian Epic', dest: 'Mediterranean', port: 'Barcelona', duration: 10, base: 1299 },
    { line: 'Carnival Cruise', ship: 'Carnival Mardi Gras', dest: 'Bahamas', port: 'Orlando', duration: 5, base: 599 },
    { line: 'Princess Cruises', ship: 'Crown Princess', dest: 'Alaska', port: 'Seattle', duration: 7, base: 1099 },
    { line: 'MSC Cruises', ship: 'MSC Bellissima', dest: 'Mediterranean', port: 'Genoa', duration: 7, base: 799 },
    { line: 'Celebrity Cruises', ship: 'Celebrity Edge', dest: 'Caribbean', port: 'Fort Lauderdale', duration: 10, base: 1499 }
  ]

  return cruises.map((cruise, i) => {
    const pricePerPerson = Math.round(cruise.base * (0.85 + Math.random() * 0.4))
    const departDate = params.departDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    const returnDate = new Date(new Date(departDate).getTime() + cruise.duration * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    return {
      id: `mock_cruise_${i}`,
      provider: cruise.line,
      shipName: cruise.ship,
      cruiseLine: cruise.line,
      destination: cruise.dest,
      duration: cruise.duration,
      departurePort: cruise.port,
      departDate,
      returnDate,
      itinerary: ['Day 1: Embarkation', 'Day 2: At Sea', 'Day 3: Port Visit', 'Day 4: Port Visit', `Day ${cruise.duration}: Disembarkation`],
      cabinType: i % 3 === 0 ? 'Interior' : i % 3 === 1 ? 'Ocean View' : 'Balcony',
      amenities: ['Pool', 'Spa', 'Multiple Restaurants', 'Entertainment', 'Casino', 'Gym', 'Kids Club'],
      image: `https://source.unsplash.com/800x500/?cruise,ship`,
      pricePerPerson,
      totalPrice: pricePerPerson * (params.adults || 2),
      currency: params.currency || 'USD',
      affiliateUrl: `https://www.cruises.com/`,
      guestRating: Math.round((4 + Math.random()) * 10) / 10,
      reviewCount: Math.floor(Math.random() * 5000) + 500,
      score: Math.round((5 - (pricePerPerson / cruise.base - 0.85)) * 10) / 10
    }
  })
}

export function generateMockPackages(params: any) {
  const packages = [
    { title: 'Beach Paradise Getaway', dest: 'Cancun', base: 1299 },
    { title: 'European Discovery Tour', dest: 'Paris', base: 2499 },
    { title: 'Tropical Island Escape', dest: 'Bali', base: 1899 },
    { title: 'City Breaks Bundle', dest: 'New York', base: 899 },
    { title: 'Mountain Adventure Pack', dest: 'Colorado', base: 1099 },
    { title: 'Heritage Explorer', dest: 'Rome', base: 1999 }
  ]

  return packages.map((pkg, i) => {
    const pricePerPerson = Math.round(pkg.base * (0.85 + Math.random() * 0.4))
    return {
      id: `mock_pkg_${i}`,
      provider: i % 2 === 0 ? 'Expedia' : 'KAYAK',
      title: pkg.title,
      destination: pkg.dest,
      origin: params.origin || 'NYC',
      departDate: params.departDate || '',
      returnDate: params.returnDate || '',
      duration: Math.round((new Date(params.returnDate).getTime() - new Date(params.departDate).getTime()) / (1000 * 60 * 60 * 24)),
      adults: params.adults || 2,
      includes: ['Round-trip flights', 'Hotel accommodation', 'Airport transfers', i % 2 === 0 ? 'Daily breakfast' : 'All meals', i % 3 === 0 ? 'Guided tours' : 'City map'],
      description: `Discover the best of ${pkg.dest} with this all-inclusive package. Enjoy seamless travel with everything taken care of.`,
      image: `https://source.unsplash.com/800x500/?travel,${encodeURIComponent(pkg.dest)}`,
      totalPrice: pricePerPerson * (params.adults || 2),
      pricePerPerson,
      currency: params.currency || 'USD',
      affiliateUrl: `https://www.expedia.com/`,
      score: Math.round((4.5 + Math.random() * 0.5) * 10) / 10,
      savings: Math.round(pricePerPerson * 0.15)
    }
  })
}

// =====================
// CACHE UTILITIES
// =====================
export async function getCached(db: D1Database, key: string): Promise<any | null> {
  try {
    const row = await db.prepare(
      'SELECT data FROM search_cache WHERE cache_key = ? AND expires_at > ?'
    ).bind(key, new Date().toISOString()).first() as any
    if (row?.data) return JSON.parse(row.data)
    return null
  } catch { return null }
}

export async function setCache(db: D1Database, key: string, data: any, ttlSeconds = 300) {
  try {
    const id = crypto.randomUUID()
    const expires = new Date(Date.now() + ttlSeconds * 1000).toISOString()
    await db.prepare(
      'INSERT OR REPLACE INTO search_cache (id, cache_key, data, expires_at) VALUES (?, ?, ?, ?)'
    ).bind(id, key, JSON.stringify(data), expires).run()
  } catch {}
}

export async function trackApiUsage(
  db: D1Database,
  apiName: string,
  endpoint: string,
  userId: string | undefined,
  responseTimeMs: number,
  statusCode: number,
  errorMessage?: string
) {
  try {
    await db.prepare(`
      INSERT INTO api_usage (id, api_name, endpoint, user_id, response_time_ms, status_code, error_message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(), apiName, endpoint,
      userId || null, responseTimeMs, statusCode,
      errorMessage || null, new Date().toISOString()
    ).run()
  } catch {}
}

export function sortAndScore<T extends { price: number; score?: number }>(
  results: T[],
  sortBy: string
): T[] {
  switch (sortBy) {
    case 'price':
      return [...results].sort((a, b) => a.price - b.price)
    case 'price_desc':
      return [...results].sort((a, b) => b.price - a.price)
    case 'score':
    case 'best':
      return [...results].sort((a, b) => (b.score || 0) - (a.score || 0))
    default:
      return results
  }
}
