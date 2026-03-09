import { Hono } from 'hono'
import { serveStatic } from 'hono/cloudflare-workers'
import { AppEnv } from './types'
import { loggingMiddleware, corsMiddleware, securityHeadersMiddleware } from './middleware'
import authRoutes from './routes/auth'
import flightRoutes from './routes/flights'
import hotelRoutes from './routes/hotels'
import searchRoutes from './routes/search'
import userRoutes from './routes/user'
import adminRoutes from './routes/admin'
import bookingRoutes from './routes/bookings'
import searchFlightsRouter from './routes/searchFlights'
import { runIngestion } from './lib/ingestion'

const app = new Hono<AppEnv>()

// Global middleware
app.use('*', loggingMiddleware)
app.use('*', securityHeadersMiddleware)
app.use('/api/*', corsMiddleware)

// Static files
app.use('/static/*', serveStatic({ root: './public' }))
app.use('/favicon.ico', serveStatic({ path: './public/favicon.svg' }))
app.use('/favicon.svg', serveStatic({ path: './public/favicon.svg' }))

// API Routes
app.route('/api/auth', authRoutes)
app.route('/api/search/flights', flightRoutes)
app.route('/api/search/hotels', hotelRoutes)
app.route('/api/search', searchRoutes)
app.route('/api/user', userRoutes)
app.route('/api/admin', adminRoutes)
app.route('/api/bookings', bookingRoutes)
app.route('/api/search-flights', searchFlightsRouter)

// Health check
app.get('/api/health', (c) => {
  return c.json({
    status: 'healthy',
    service: 'GlobalDealHunter API',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  })
})

// Sitemap
app.get('/sitemap.xml', (c) => {
  const baseUrl = c.env.APP_URL || 'https://globaldeal-hunter.pages.dev'
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${baseUrl}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>
  <url><loc>${baseUrl}/search/flights</loc><changefreq>daily</changefreq><priority>0.9</priority></url>
  <url><loc>${baseUrl}/search/hotels</loc><changefreq>daily</changefreq><priority>0.9</priority></url>
  <url><loc>${baseUrl}/search/resorts</loc><changefreq>daily</changefreq><priority>0.8</priority></url>
  <url><loc>${baseUrl}/search/cruises</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>
  <url><loc>${baseUrl}/search/packages</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>
  <url><loc>${baseUrl}/search/cars</loc><changefreq>daily</changefreq><priority>0.7</priority></url>
</urlset>`
  c.header('Content-Type', 'application/xml')
  return c.body(sitemap)
})

// robots.txt
app.get('/robots.txt', (c) => {
  const baseUrl = c.env.APP_URL || 'https://globaldeal-hunter.pages.dev'
  return c.text(`User-agent: *\nAllow: /\nSitemap: ${baseUrl}/sitemap.xml\n`)
})

// Main SPA - serve the HTML application
const htmlApp = (title = 'GlobalDealHunter - Compare Travel Deals') => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <meta name="description" content="Compare flights, hotels, resorts, cruises, vacation packages and car rentals from hundreds of providers. Find the best travel deals in real-time.">
  <meta name="keywords" content="cheap flights, hotels, travel deals, vacation packages, car rentals, cruises, metasearch">
  <meta property="og:title" content="GlobalDealHunter - Compare Travel Deals">
  <meta property="og:description" content="Find the best travel deals. Compare prices from 100+ providers instantly.">
  <meta property="og:type" content="website">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="stylesheet" href="/static/styles.css">
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css">
  <script>
    // Tailwind config
    tailwind.config = {
      theme: {
        extend: {
          colors: {
            primary: { 50: '#eff6ff', 100: '#dbeafe', 500: '#3b82f6', 600: '#2563eb', 700: '#1d4ed8', 800: '#1e40af', 900: '#1e3a8a' },
            secondary: { 500: '#8b5cf6', 600: '#7c3aed' },
            accent: { 400: '#fb923c', 500: '#f97316', 600: '#ea580c' }
          }
        }
      }
    }
  </script>
</head>
<body class="bg-gray-50 min-h-screen">
  <div id="app"></div>
  <script src="https://cdn.jsdelivr.net/npm/axios@1.6.0/dist/axios.min.js"></script>
  <script src="https://accounts.google.com/gsi/client" async defer></script>
  <script src="/static/app.js"></script>
</body>
</html>`

// SPA routes
const spaRoutes = ['/', '/login', '/register', '/dashboard', '/dashboard/*',
  '/search/*', '/booking/*', '/admin', '/admin/*']

spaRoutes.forEach(route => {
  app.get(route, (c) => c.html(htmlApp()))
})

// 404 handler
app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ success: false, error: 'API endpoint not found' }, 404)
  }
  return c.html(htmlApp())
})

// Global error handler
app.onError((err, c) => {
  console.error('Unhandled error:', err)
  if (c.req.path.startsWith('/api/')) {
    return c.json({ success: false, error: 'Internal server error' }, 500)
  }
  return c.html(htmlApp(), 500)
})

// ─────────────────────────────────────────────────────────────────────────────
// Cloudflare scheduled handler (Cron Trigger)
// Wrangler cron: "0,30 * * * *"  (every 30 minutes)
// ─────────────────────────────────────────────────────────────────────────────
export default {
  fetch: app.fetch,

  async scheduled(event: ScheduledEvent, env: AppEnv['Bindings'], ctx: ExecutionContext) {
    console.log(`[Cron] Triggered at ${new Date(event.scheduledTime).toISOString()} (cron: ${event.cron})`)
    ctx.waitUntil(
      runIngestion(
        {
          DB:  env.DB,
          R2:  (env as any).R2,
          AVIATIONSTACK_API_KEY: (env as any).AVIATIONSTACK_API_KEY,
        },
        'scheduled',
      ).then(result => {
        console.log('[Cron] Ingestion complete:', JSON.stringify(result))
      }).catch(err => {
        console.error('[Cron] Ingestion failed:', err)
      })
    )
  },
}
