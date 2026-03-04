# ✈️ GlobalDealHunter

**A Production-Ready Travel Metasearch Platform**  
Compare flights, hotels, resorts, cruises, vacation packages and car rentals from 100+ providers in real-time.

![GlobalDealHunter](https://img.shields.io/badge/GlobalDealHunter-v1.0.0-blue)
![Cloudflare Pages](https://img.shields.io/badge/Deployed_on-Cloudflare_Pages-orange)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue)
![Hono](https://img.shields.io/badge/Hono-4.x-red)

## 🌐 Live URLs
- **Production:** https://globaldeal-hunter.pages.dev
- **API Health:** https://globaldeal-hunter.pages.dev/api/health
- **Sitemap:** https://globaldeal-hunter.pages.dev/sitemap.xml
- **Robots:** https://globaldeal-hunter.pages.dev/robots.txt
- **CF Dashboard:** https://dash.cloudflare.com/05ec62c00b1a271e2caefd03785128f2/pages/view/globaldeal-hunter

### 🚀 Deployment Status: ✅ LIVE on Cloudflare Pages
- **Database:** Cloudflare D1 `gdh-production` — bound & 10 tables migrated
- **Edge Network:** Global (Cloudflare)
- **Last Deployed:** 2026-03-04

---

## 🌟 Features

### Search & Compare
- ✈️ **Flights** - Compare prices from Amadeus, Travelpayouts, Skyscanner
- 🏨 **Hotels** - Aggregated from Amadeus, Booking.com, Travelpayouts
- 🌴 **Resorts** - Luxury 4-5 star resort search with amenity filters
- 🚢 **Cruises** - Multiple cruise lines, destinations, durations
- 📦 **Vacation Packages** - All-inclusive bundled deals
- 🚗 **Car Rentals** - Hertz, Enterprise, Avis and more

### AI & Intelligence
- 🤖 **AI Deal Scoring** - Proprietary algorithm scores every deal 0-10
- 💰 **Best Deal Badge** - AI-powered best value identification  
- 📊 **Price Comparison** - Side-by-side pricing from all providers
- 🏷️ **Cheapest Flags** - Instant cheapest option identification

### User Features
- 🔐 **Authentication** - Email/password + Google OAuth
- 💾 **Save Trips** - Wishlist functionality for future reference
- 📋 **Booking History** - Track all your travel bookings
- 👤 **User Dashboard** - Personal travel management hub

### Admin Features
- 📈 **Revenue Dashboard** - Total revenue and commission tracking
- 🔌 **API Usage Monitor** - Track all third-party API calls
- 👥 **User Management** - View, activate/deactivate users
- 📊 **Booking Analytics** - Bookings by type, status, revenue
- 🗃️ **Cache Management** - Clear expired cache entries

### Technical
- ⚡ **Real-time Caching** - 5-minute cache for flight results, 10-min for hotels
- 🛡️ **Rate Limiting** - 30 req/min (guest), 120 req/min (logged in)
- 🔒 **JWT Auth** - Secure token-based authentication
- 💳 **Stripe Integration** - Payment intent creation for bookings
- 🌐 **SEO Optimized** - Sitemap.xml, robots.txt, meta tags
- 📱 **Mobile-First** - Fully responsive Tailwind CSS design

---

## 🏗️ Project Structure

```
webapp/
├── src/
│   ├── index.ts              # Main Hono app, routing, HTML shell
│   ├── types/
│   │   └── index.ts          # TypeScript interfaces & types
│   ├── middleware/
│   │   └── index.ts          # Auth, rate limiting, CORS, logging
│   ├── routes/
│   │   ├── auth.ts           # Register, login, Google OAuth
│   │   ├── flights.ts        # Flight search aggregation
│   │   ├── hotels.ts         # Hotel search aggregation
│   │   ├── search.ts         # Cars, cruises, packages, resorts
│   │   ├── user.ts           # Profile, saved trips, bookings
│   │   ├── admin.ts          # Admin stats, user mgmt, analytics
│   │   └── bookings.ts       # Booking creation, Stripe payments
│   ├── lib/
│   │   └── travelApis.ts     # Amadeus, Travelpayouts clients + mock data
│   └── utils/
│       └── password.ts       # PBKDF2 Web Crypto password hashing
├── public/
│   ├── static/
│   │   ├── app.js            # Frontend SPA (vanilla JS)
│   │   └── styles.css        # Custom CSS + animations
│   └── favicon.svg
├── migrations/
│   └── 0001_initial_schema.sql  # D1 database schema
├── dist/                     # Built output (generated)
├── ecosystem.config.cjs      # PM2 config for local dev
├── wrangler.jsonc            # Cloudflare Workers config
├── vite.config.ts            # Build config
├── tsconfig.json
├── package.json
├── .env.example              # Environment variable template
├── .dev.vars                 # Local development env vars
└── seed.sql                  # Test data for development
```

---

## 🗄️ Database Schema

### Tables

| Table | Purpose |
|-------|---------|
| `users` | User accounts with OAuth support |
| `sessions` | JWT session tracking |
| `searches` | Search history analytics |
| `saved_trips` | User wishlist/saved deals |
| `bookings` | Booking records with commission tracking |
| `api_usage` | Third-party API monitoring |
| `rate_limits` | Request throttling |
| `search_cache` | Response caching |
| `analytics_events` | User behavior tracking |

---

## 🔌 API Endpoints

### Authentication
```
POST /api/auth/register      Register with email/password
POST /api/auth/login         Login with email/password
POST /api/auth/google        Google OAuth login
GET  /api/auth/me            Get current user
POST /api/auth/logout        Logout
```

### Search
```
GET /api/search/flights?origin=NYC&destination=LON&departDate=2026-04-01&adults=2
GET /api/search/hotels?destination=Paris&checkIn=2026-04-01&checkOut=2026-04-07&adults=2
GET /api/search/resorts?destination=Cancun&checkIn=2026-04-01&checkOut=2026-04-07
GET /api/search/cruises?destination=Caribbean&adults=2
GET /api/search/cars?pickupLocation=NYC&pickupDate=2026-04-01&dropoffDate=2026-04-08
GET /api/search/packages?origin=NYC&departDate=2026-04-01&returnDate=2026-04-14&adults=2
```

**Common query params:** `sortBy=price|rating|score|duration`, `maxPrice=500`, `page=1`, `perPage=20`

**Flight specific:** `cabinClass=economy|business|first`, `nonStop=true`, `maxStops=0|1|2`

**Hotel specific:** `minStars=3`, `minRating=7`, `amenities=Pool,Spa`, `rooms=2`

### User (requires auth)
```
GET  /api/user/profile           Get user profile
PUT  /api/user/profile           Update profile
GET  /api/user/saved-trips       List saved trips
POST /api/user/saved-trips       Save a trip
DEL  /api/user/saved-trips/:id   Remove saved trip
GET  /api/user/bookings          Booking history
GET  /api/user/search-history    Recent searches
```

### Bookings
```
POST /api/bookings                  Create booking (affiliate tracking)
POST /api/bookings/:id/confirm      Confirm booking
GET  /api/bookings/:id              Get booking details
POST /api/bookings/stripe/create-intent  Create Stripe payment intent
```

### Admin (admin role required)
```
GET  /api/admin/stats           Platform overview stats
GET  /api/admin/users           List all users
PUT  /api/admin/users/:id       Update user role/status
GET  /api/admin/bookings        All bookings with filters
GET  /api/admin/api-usage       API call logs
POST /api/admin/cache/clear     Clear expired cache
```

---

## ⚙️ Environment Variables

Copy `.env.example` to `.dev.vars` for local development:

```bash
cp .env.example .dev.vars
```

| Variable | Required | Description |
|----------|----------|-------------|
| `JWT_SECRET` | ✅ | Min 32 char random secret for JWT signing |
| `APP_URL` | ✅ | Your application URL |
| `AMADEUS_API_KEY` | Optional | Amadeus developer API key |
| `AMADEUS_API_SECRET` | Optional | Amadeus developer secret |
| `TRAVELPAYOUTS_TOKEN` | Optional | Travelpayouts affiliate token |
| `BOOKING_COM_AFFILIATE_ID` | Optional | Booking.com affiliate ID |
| `GOOGLE_CLIENT_ID` | Optional | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Optional | Google OAuth client secret |
| `STRIPE_SECRET_KEY` | Optional | Stripe secret key for payments |

> **Note:** The app works fully with mock/demo data if no API keys are configured.

---

## 🚀 Deployment Guide

### Local Development

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Set up environment:**
   ```bash
   cp .env.example .dev.vars
   # Edit .dev.vars with your API keys
   ```

3. **Apply database migrations:**
   ```bash
   npm run db:migrate:local
   # Optional: seed test data
   npm run db:seed
   ```

4. **Build the project:**
   ```bash
   npm run build
   ```

5. **Start with PM2:**
   ```bash
   pm2 start ecosystem.config.cjs
   ```

6. **Access:** `http://localhost:3000`

---

### Production Deployment to Cloudflare Pages

#### Step 1: Install Wrangler CLI
```bash
npm install -g wrangler
wrangler login
```

#### Step 2: Create D1 Database
```bash
npx wrangler d1 create gdh-production
# Copy the database_id output to wrangler.jsonc
```

#### Step 3: Update wrangler.jsonc
```jsonc
{
  "name": "globaldealhu-nter",
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "gdh-production",
      "database_id": "YOUR_ACTUAL_DATABASE_ID_HERE"
    }
  ]
}
```

#### Step 4: Apply Migrations to Production
```bash
npm run db:migrate:prod
```

#### Step 5: Create Cloudflare Pages Project
```bash
npx wrangler pages project create globaldealhu-nter \
  --production-branch main \
  --compatibility-date 2024-01-01
```

#### Step 6: Set Production Secrets
```bash
npx wrangler pages secret put JWT_SECRET --project-name globaldealhu-nter
npx wrangler pages secret put AMADEUS_API_KEY --project-name globaldealhu-nter
npx wrangler pages secret put AMADEUS_API_SECRET --project-name globaldealhu-nter
npx wrangler pages secret put TRAVELPAYOUTS_TOKEN --project-name globaldealhu-nter
npx wrangler pages secret put GOOGLE_CLIENT_ID --project-name globaldealhu-nter
npx wrangler pages secret put STRIPE_SECRET_KEY --project-name globaldealhu-nter
# Add all other secrets from .env.example
```

#### Step 7: Build and Deploy
```bash
npm run build
npx wrangler pages deploy dist --project-name globaldealhu-nter
```

Your app will be live at: `https://globaldealhu-nter.pages.dev`

---

## 🔑 API Key Setup

### 1. Amadeus (Flights & Hotels)
- Register at [developers.amadeus.com](https://developers.amadeus.com)
- Create new app → get API Key + Secret
- Test URL: `https://test.api.amadeus.com`
- Production URL: `https://api.amadeus.com` (requires approval)

### 2. Travelpayouts (Flights & Hotels Affiliate)
- Register at [travelpayouts.com](https://www.travelpayouts.com)
- Go to Developers → API tokens
- Free access, earn commissions on bookings

### 3. Booking.com Affiliate
- Apply at [partner.booking.com](https://partner.booking.com)
- Get Affiliate ID after approval
- Commission: ~4-6% on completed bookings

### 4. Google Places API (Autocomplete)
- [console.cloud.google.com](https://console.cloud.google.com)
- Enable "Places API" and "Maps JavaScript API"
- Create API Key, restrict to your domain

### 5. Google OAuth
- Same Google Cloud Console project
- Create OAuth 2.0 credentials
- Add redirect URI: `https://your-domain.com/api/auth/google`

### 6. Stripe (Payments)
- [stripe.com](https://stripe.com)
- Dashboard → Developers → API Keys
- Use `sk_test_...` for testing, `sk_live_...` for production

---

## 🛡️ Security Features

| Feature | Implementation |
|---------|---------------|
| Password Hashing | PBKDF2 with Web Crypto API (100k iterations) |
| JWT Auth | HS256 signed tokens, 7-day expiry |
| Rate Limiting | Per-IP (30/min) and per-user (120/min) |
| CORS | Restricted to API routes only |
| Security Headers | X-Frame-Options, X-Content-Type-Options, XSS Protection |
| Input Validation | Email regex, password length enforcement |
| Role-Based Access | User/Admin roles with middleware enforcement |
| SQL Injection | Parameterized queries via D1 prepared statements |

---

## 📊 Data Architecture

### Storage Services
- **Cloudflare D1** - Primary database (SQLite at edge)
  - Users, sessions, bookings, searches
  - Migrations managed in `/migrations/`
  
### Caching Strategy
- Flight results cached 5 minutes
- Hotel results cached 10 minutes  
- Car/cruise/package results cached 10 minutes
- Cache stored in D1 `search_cache` table
- Automatic expired cache cleanup via admin API

### Commission Tracking
- 3% base commission rate tracked per booking
- All affiliate link clicks recorded in `bookings` table
- Revenue reporting available in Admin Dashboard

---

## 🤝 Contributing

1. Fork the repository
2. Create feature branch: `git checkout -b feature/my-feature`
3. Commit changes: `git commit -m 'Add my feature'`
4. Push to branch: `git push origin feature/my-feature`
5. Open a Pull Request

---

## 📄 License

MIT License - see LICENSE file for details.

---

## 🔮 Roadmap

- [ ] Email notifications for price drops
- [ ] Cryptocurrency payments (USDC via Coinbase)
- [ ] Multi-language support (i18n)
- [ ] Native mobile app (React Native)
- [ ] Price history charts
- [ ] Loyalty points system
- [ ] Group booking discount codes
- [ ] Live chat support integration
- [ ] Partner hotel direct booking API
- [ ] Machine learning price prediction

---

**Built with ❤️ using Hono + Cloudflare Pages + TypeScript**

*© 2024 GlobalDealHunter. All rights reserved.*
