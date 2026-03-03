// ============================================================
// GlobalDealHunter - Main Application
// ============================================================

const API = axios.create({ baseURL: '/api', timeout: 30000 });

// Intercept requests to attach auth token
API.interceptors.request.use(cfg => {
  const token = localStorage.getItem('gdh_token');
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

// ============================================================
// STATE MANAGER
// ============================================================
const state = {
  user: null,
  currentPage: '/',
  searchResults: [],
  searchLoading: false,
  searchMeta: null,
  currentTab: 'flights',
  filters: {},
  sortBy: 'price',
  savedTrips: [],
  bookings: [],
  adminStats: null,
};

function setState(updates) {
  Object.assign(state, updates);
}

// ============================================================
// AUTH
// ============================================================
async function checkAuth() {
  const token = localStorage.getItem('gdh_token');
  if (!token) return null;
  try {
    const res = await API.get('/auth/me');
    setState({ user: res.data.data });
    return res.data.data;
  } catch {
    localStorage.removeItem('gdh_token');
    return null;
  }
}

async function login(email, password) {
  const res = await API.post('/auth/login', { email, password });
  if (res.data.success) {
    localStorage.setItem('gdh_token', res.data.data.token);
    setState({ user: res.data.data.user });
    return res.data.data.user;
  }
  throw new Error(res.data.error || 'Login failed');
}

async function register(email, name, password) {
  const res = await API.post('/auth/register', { email, name, password });
  if (res.data.success) {
    localStorage.setItem('gdh_token', res.data.data.token);
    setState({ user: res.data.data.user });
    return res.data.data.user;
  }
  throw new Error(res.data.error || 'Registration failed');
}

function logout() {
  localStorage.removeItem('gdh_token');
  setState({ user: null });
  navigate('/');
  showToast('Logged out successfully', 'info');
}

// ============================================================
// NAVIGATION
// ============================================================
function navigate(path) {
  window.history.pushState({}, '', path);
  setState({ currentPage: path });
  renderApp();
  window.scrollTo(0, 0);
}

window.addEventListener('popstate', () => {
  setState({ currentPage: window.location.pathname });
  renderApp();
});

// ============================================================
// TOAST NOTIFICATIONS
// ============================================================
function showToast(message, type = 'success', duration = 4000) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }
  const icons = { success: 'fa-check-circle', error: 'fa-times-circle', info: 'fa-info-circle', warning: 'fa-exclamation-triangle' };
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<i class="fas ${icons[type] || icons.info}"></i><span>${message}</span>`;
  container.appendChild(toast);
  setTimeout(() => toast.style.opacity = '0', duration - 300);
  setTimeout(() => toast.remove(), duration);
}

// ============================================================
// MODAL
// ============================================================
function showModal(content, opts = {}) {
  closeModal();
  const overlay = document.createElement('div');
  overlay.id = 'modal-overlay';
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal-box">${content}</div>`;
  if (!opts.noClose) {
    overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });
  }
  document.body.appendChild(overlay);
}

function closeModal() {
  const el = document.getElementById('modal-overlay');
  if (el) el.remove();
}

// ============================================================
// FORMAT HELPERS
// ============================================================
function fmtPrice(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
}

function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function fmtDuration(iso) {
  if (!iso) return '';
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?/);
  if (!match) return iso;
  const h = match[1] ? `${match[1]}h` : '';
  const m = match[2] ? ` ${match[2]}m` : '';
  return h + m;
}

function stars(n) {
  return Array.from({length: 5}, (_, i) => `<i class="fas fa-star ${i < n ? 'star' : 'star-empty'}"></i>`).join('');
}

function aiScore(price, minPrice) {
  if (!minPrice || !price) return 0;
  return Math.max(0, Math.min(10, 10 - ((price - minPrice) / minPrice) * 5)).toFixed(1);
}

// ============================================================
// SKELETON LOADERS
// ============================================================
function skeletonCards(n = 4) {
  return Array.from({length: n}, () => `
    <div class="result-card p-5 mb-4">
      <div class="flex justify-between items-start">
        <div class="flex-1">
          <div class="skeleton h-5 w-48 mb-3"></div>
          <div class="skeleton h-4 w-32 mb-2"></div>
          <div class="skeleton h-4 w-64"></div>
        </div>
        <div class="ml-4 text-right">
          <div class="skeleton h-8 w-24 mb-2"></div>
          <div class="skeleton h-8 w-28"></div>
        </div>
      </div>
    </div>`).join('');
}

// ============================================================
// SEARCH FORMS
// ============================================================
function getFlightSearchForm() {
  const today = new Date().toISOString().split('T')[0];
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
  return `
  <div class="search-card">
    <div class="flex gap-4 mb-6 flex-wrap">
      <label class="flex items-center gap-2 cursor-pointer text-sm font-medium text-gray-700">
        <input type="radio" name="tripType" value="roundtrip" checked class="accent-blue-600"> Round Trip
      </label>
      <label class="flex items-center gap-2 cursor-pointer text-sm font-medium text-gray-700">
        <input type="radio" name="tripType" value="oneway" class="accent-blue-600"> One Way
      </label>
    </div>
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
      <div class="relative lg:col-span-1">
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">From</label>
        <div class="relative">
          <i class="fas fa-plane-departure search-input-icon"></i>
          <input id="flight-origin" type="text" class="search-input pl-9" placeholder="City or airport (e.g. NYC)" autocomplete="off">
        </div>
      </div>
      <div class="relative lg:col-span-1">
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">To</label>
        <div class="relative">
          <i class="fas fa-plane-arrival search-input-icon"></i>
          <input id="flight-destination" type="text" class="search-input pl-9" placeholder="City or airport (e.g. LHR)" autocomplete="off">
        </div>
      </div>
      <div class="relative lg:col-span-1">
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Depart</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="flight-depart" type="date" class="search-input pl-9" value="${nextWeek}" min="${today}">
        </div>
      </div>
      <div class="relative lg:col-span-1" id="return-date-wrapper">
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Return</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="flight-return" type="date" class="search-input pl-9" value="${new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]}" min="${today}">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Passengers</label>
        <select id="flight-adults" class="search-input">
          ${[1,2,3,4,5,6].map(n=>`<option value="${n}" ${n===1?'selected':''}>${n} Adult${n>1?'s':''}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="flex flex-wrap gap-3 mt-4 items-center">
      <select id="flight-cabin" class="search-input w-auto text-sm">
        <option value="economy">Economy</option>
        <option value="premium_economy">Premium Economy</option>
        <option value="business">Business</option>
        <option value="first">First Class</option>
      </select>
      <label class="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
        <input type="checkbox" id="nonstop-only" class="accent-blue-600"> Nonstop only
      </label>
      <button class="btn-primary btn-lg ml-auto" onclick="searchFlights()">
        <i class="fas fa-search mr-2"></i>Search Flights
      </button>
    </div>
  </div>`;
}

function getHotelSearchForm() {
  const today = new Date().toISOString().split('T')[0];
  const checkIn = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
  const checkOut = new Date(Date.now() + 10 * 86400000).toISOString().split('T')[0];
  return `
  <div class="search-card">
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
      <div class="lg:col-span-2">
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Destination</label>
        <div class="relative">
          <i class="fas fa-map-marker-alt search-input-icon"></i>
          <input id="hotel-dest" type="text" class="search-input pl-9" placeholder="City, region, or hotel name">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Check-in</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="hotel-checkin" type="date" class="search-input pl-9" value="${checkIn}" min="${today}">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Check-out</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="hotel-checkout" type="date" class="search-input pl-9" value="${checkOut}" min="${today}">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Guests</label>
        <select id="hotel-adults" class="search-input">
          ${[1,2,3,4].map(n=>`<option value="${n}" ${n===2?'selected':''}>${n} Guest${n>1?'s':''}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="flex flex-wrap gap-3 mt-4 items-center">
      <select id="hotel-rooms" class="search-input w-auto text-sm">
        ${[1,2,3,4].map(n=>`<option value="${n}">${n} Room${n>1?'s':''}</option>`).join('')}
      </select>
      <select id="hotel-stars" class="search-input w-auto text-sm">
        <option value="">Any star rating</option>
        <option value="5">5 Stars</option>
        <option value="4">4+ Stars</option>
        <option value="3">3+ Stars</option>
      </select>
      <button class="btn-primary btn-lg ml-auto" onclick="searchHotels()">
        <i class="fas fa-search mr-2"></i>Search Hotels
      </button>
    </div>
  </div>`;
}

function getCruiseSearchForm() {
  const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
  return `
  <div class="search-card">
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Destination</label>
        <select id="cruise-dest" class="search-input">
          <option value="">Any Destination</option>
          <option value="Caribbean">Caribbean</option>
          <option value="Mediterranean">Mediterranean</option>
          <option value="Alaska">Alaska</option>
          <option value="Bahamas">Bahamas</option>
          <option value="Europe">Europe</option>
          <option value="Asia">Asia</option>
          <option value="Hawaii">Hawaii</option>
          <option value="South America">South America</option>
        </select>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Departure Date</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="cruise-depart" type="date" class="search-input pl-9" value="${nextMonth}">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Duration</label>
        <select id="cruise-duration" class="search-input">
          <option value="">Any Duration</option>
          <option value="3-5">3-5 Nights</option>
          <option value="6-9">6-9 Nights</option>
          <option value="10-14">10-14 Nights</option>
          <option value="15+">15+ Nights</option>
        </select>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Guests</label>
        <select id="cruise-adults" class="search-input">
          ${[1,2,3,4,5,6].map(n=>`<option value="${n}" ${n===2?'selected':''}>${n} Guest${n>1?'s':''}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="flex justify-end mt-4">
      <button class="btn-primary btn-lg" onclick="searchCruises()">
        <i class="fas fa-search mr-2"></i>Search Cruises
      </button>
    </div>
  </div>`;
}

function getCarSearchForm() {
  const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
  return `
  <div class="search-card">
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="lg:col-span-2">
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Pickup Location</label>
        <div class="relative">
          <i class="fas fa-map-marker-alt search-input-icon"></i>
          <input id="car-pickup" type="text" class="search-input pl-9" placeholder="City, airport, or address">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Pickup Date</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="car-pickup-date" type="date" class="search-input pl-9" value="${tomorrow}">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Return Date</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="car-dropoff-date" type="date" class="search-input pl-9" value="${nextWeek}">
        </div>
      </div>
    </div>
    <div class="flex flex-wrap gap-3 mt-4 items-center">
      <label class="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
        <input type="checkbox" id="different-return" class="accent-blue-600"> Return to different location
      </label>
      <select id="car-type" class="search-input w-auto text-sm">
        <option value="">Any car type</option>
        <option value="economy">Economy</option>
        <option value="compact">Compact</option>
        <option value="suv">SUV</option>
        <option value="luxury">Luxury</option>
        <option value="sports">Sports</option>
        <option value="minivan">Minivan</option>
        <option value="electric">Electric</option>
      </select>
      <button class="btn-primary btn-lg ml-auto" onclick="searchCars()">
        <i class="fas fa-search mr-2"></i>Search Cars
      </button>
    </div>
  </div>`;
}

function getPackageSearchForm() {
  const today = new Date().toISOString().split('T')[0];
  const depart = new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0];
  const ret = new Date(Date.now() + 21 * 86400000).toISOString().split('T')[0];
  return `
  <div class="search-card">
    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">From</label>
        <div class="relative">
          <i class="fas fa-plane-departure search-input-icon"></i>
          <input id="pkg-origin" type="text" class="search-input pl-9" placeholder="Departure city">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Destination</label>
        <div class="relative">
          <i class="fas fa-map-marker-alt search-input-icon"></i>
          <input id="pkg-dest" type="text" class="search-input pl-9" placeholder="Where to?">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Depart</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="pkg-depart" type="date" class="search-input pl-9" value="${depart}" min="${today}">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Return</label>
        <div class="relative">
          <i class="fas fa-calendar search-input-icon"></i>
          <input id="pkg-return" type="date" class="search-input pl-9" value="${ret}" min="${today}">
        </div>
      </div>
      <div>
        <label class="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">Travelers</label>
        <select id="pkg-adults" class="search-input">
          ${[1,2,3,4,5,6].map(n=>`<option value="${n}" ${n===2?'selected':''}>${n} Person${n>1?'s':''}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="flex justify-end mt-4">
      <button class="btn-primary btn-lg" onclick="searchPackages()">
        <i class="fas fa-search mr-2"></i>Search Packages
      </button>
    </div>
  </div>`;
}

// ============================================================
// SEARCH FUNCTIONS
// ============================================================
async function searchFlights() {
  const origin = document.getElementById('flight-origin')?.value?.trim().toUpperCase();
  const destination = document.getElementById('flight-destination')?.value?.trim().toUpperCase();
  const departDate = document.getElementById('flight-depart')?.value;
  const returnDate = document.getElementById('flight-return')?.value;
  const adults = document.getElementById('flight-adults')?.value || '1';
  const cabinClass = document.getElementById('flight-cabin')?.value || 'economy';
  const nonStop = document.getElementById('nonstop-only')?.checked;
  const tripType = document.querySelector('input[name="tripType"]:checked')?.value || 'roundtrip';

  if (!origin || !destination || !departDate) {
    showToast('Please fill in all required fields', 'error'); return;
  }

  const params = { origin, destination, departDate, adults, cabinClass };
  if (tripType === 'roundtrip' && returnDate) params.returnDate = returnDate;
  if (nonStop) params.nonStop = 'true';

  navigate('/search/flights');
  setState({ searchLoading: true, searchResults: [], currentTab: 'flights', filters: params });
  renderSearchResults();

  try {
    const res = await API.get('/search/flights', { params });
    setState({ searchResults: res.data.data || [], searchMeta: res.data.meta, searchLoading: false });
  } catch (err) {
    setState({ searchLoading: false, searchResults: [] });
    showToast('Search failed. Please try again.', 'error');
  }
  renderSearchResults();
}

async function searchHotels() {
  const destination = document.getElementById('hotel-dest')?.value?.trim();
  const checkIn = document.getElementById('hotel-checkin')?.value;
  const checkOut = document.getElementById('hotel-checkout')?.value;
  const adults = document.getElementById('hotel-adults')?.value || '2';
  const rooms = document.getElementById('hotel-rooms')?.value || '1';
  const minStars = document.getElementById('hotel-stars')?.value;

  if (!destination || !checkIn || !checkOut) {
    showToast('Please fill in all required fields', 'error'); return;
  }

  const params = { destination, checkIn, checkOut, adults, rooms };
  if (minStars) params.minStars = minStars;

  navigate('/search/hotels');
  setState({ searchLoading: true, searchResults: [], currentTab: 'hotels', filters: params });
  renderSearchResults();

  try {
    const res = await API.get('/search/hotels', { params });
    setState({ searchResults: res.data.data || [], searchMeta: res.data.meta, searchLoading: false });
  } catch (err) {
    setState({ searchLoading: false, searchResults: [] });
    showToast('Search failed. Please try again.', 'error');
  }
  renderSearchResults();
}

async function searchCruises() {
  const destination = document.getElementById('cruise-dest')?.value;
  const departDate = document.getElementById('cruise-depart')?.value;
  const adults = document.getElementById('cruise-adults')?.value || '2';
  const params = { adults };
  if (destination) params.destination = destination;
  if (departDate) params.departDate = departDate;

  navigate('/search/cruises');
  setState({ searchLoading: true, searchResults: [], currentTab: 'cruises', filters: params });
  renderSearchResults();

  try {
    const res = await API.get('/search/cruises', { params });
    setState({ searchResults: res.data.data || [], searchMeta: res.data.meta, searchLoading: false });
  } catch (err) {
    setState({ searchLoading: false, searchResults: [] });
    showToast('Search failed. Please try again.', 'error');
  }
  renderSearchResults();
}

async function searchCars() {
  const pickupLocation = document.getElementById('car-pickup')?.value?.trim();
  const pickupDate = document.getElementById('car-pickup-date')?.value;
  const dropoffDate = document.getElementById('car-dropoff-date')?.value;
  const carType = document.getElementById('car-type')?.value;

  if (!pickupLocation || !pickupDate || !dropoffDate) {
    showToast('Please fill in all required fields', 'error'); return;
  }

  const params = { pickupLocation, pickupDate, dropoffDate };
  if (carType) params.carType = carType;

  navigate('/search/cars');
  setState({ searchLoading: true, searchResults: [], currentTab: 'cars', filters: params });
  renderSearchResults();

  try {
    const res = await API.get('/search/cars', { params });
    setState({ searchResults: res.data.data || [], searchMeta: res.data.meta, searchLoading: false });
  } catch (err) {
    setState({ searchLoading: false, searchResults: [] });
    showToast('Search failed. Please try again.', 'error');
  }
  renderSearchResults();
}

async function searchPackages() {
  const origin = document.getElementById('pkg-origin')?.value?.trim();
  const destination = document.getElementById('pkg-dest')?.value?.trim();
  const departDate = document.getElementById('pkg-depart')?.value;
  const returnDate = document.getElementById('pkg-return')?.value;
  const adults = document.getElementById('pkg-adults')?.value || '2';

  if (!departDate || !returnDate) {
    showToast('Please enter travel dates', 'error'); return;
  }

  const params = { departDate, returnDate, adults };
  if (origin) params.origin = origin;
  if (destination) params.destination = destination;

  navigate('/search/packages');
  setState({ searchLoading: true, searchResults: [], currentTab: 'packages', filters: params });
  renderSearchResults();

  try {
    const res = await API.get('/search/packages', { params });
    setState({ searchResults: res.data.data || [], searchMeta: res.data.meta, searchLoading: false });
  } catch (err) {
    setState({ searchLoading: false, searchResults: [] });
    showToast('Search failed. Please try again.', 'error');
  }
  renderSearchResults();
}

// ============================================================
// RESULT CARD RENDERERS
// ============================================================
function renderFlightCard(flight, idx) {
  const minPrice = Math.min(...state.searchResults.map(f => f.price));
  const isCheapest = flight.price === minPrice;
  const score = aiScore(flight.price, minPrice);
  const isBestDeal = parseFloat(score) >= 8.5 && idx < 2;
  const stops = flight.stops === 0 ? '<span class="badge badge-green">Nonstop</span>' :
    flight.stops === 1 ? `<span class="badge badge-orange">${flight.stops} stop</span>` :
    `<span class="badge badge-red">${flight.stops} stops</span>`;

  return `
  <div class="result-card p-5 mb-3 fade-in" style="animation-delay:${idx*0.05}s">
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div class="flex-1">
        <div class="flex items-center gap-3 mb-3">
          <div class="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center text-xl">${flight.providerIcon || '✈️'}</div>
          <div>
            <div class="font-semibold text-gray-900">${flight.airline}</div>
            <div class="text-xs text-gray-500">${flight.flightNumber} · ${flight.aircraft || 'Commercial Aircraft'}</div>
          </div>
          <div class="flex gap-2 ml-2 flex-wrap">
            ${isCheapest ? '<span class="cheapest-badge">💰 Cheapest</span>' : ''}
            ${isBestDeal ? '<span class="ai-badge"><i class="fas fa-robot"></i> AI Best Deal</span>' : ''}
          </div>
        </div>
        <div class="flex items-center gap-4">
          <div class="text-center">
            <div class="text-xl font-bold text-gray-900">${fmtTime(flight.departTime)}</div>
            <div class="text-sm font-semibold text-blue-600">${flight.origin}</div>
            <div class="text-xs text-gray-400">${fmtDate(flight.departTime)}</div>
          </div>
          <div class="flex-1 px-4">
            <div class="text-center text-xs text-gray-400 mb-1">${fmtDuration(flight.duration)}</div>
            <div class="flight-line mx-auto" style="max-width:180px"></div>
            <div class="text-center mt-1">${stops}</div>
          </div>
          <div class="text-center">
            <div class="text-xl font-bold text-gray-900">${fmtTime(flight.arrivalTime)}</div>
            <div class="text-sm font-semibold text-blue-600">${flight.destination}</div>
            <div class="text-xs text-gray-400">${fmtDate(flight.arrivalTime)}</div>
          </div>
        </div>
        <div class="flex gap-3 mt-3 flex-wrap">
          <span class="badge badge-gray"><i class="fas fa-suitcase mr-1"></i>${flight.baggage || 'Check policy'}</span>
          <span class="badge badge-gray"><i class="fas fa-chair mr-1"></i>${flight.cabinClass?.replace('_', ' ')}</span>
          ${flight.refundable ? '<span class="badge badge-green"><i class="fas fa-undo mr-1"></i>Refundable</span>' : ''}
          <span class="provider-badge"><i class="fas fa-globe mr-1"></i>${flight.provider}</span>
        </div>
      </div>
      <div class="flex flex-row md:flex-col items-center md:items-end justify-between md:justify-center gap-3 md:min-w-[160px]">
        <div class="text-right">
          <div class="price-tag">${fmtPrice(flight.price, flight.currency)}</div>
          <div class="price-sub">per person · all taxes incl.</div>
          <div class="text-xs text-gray-400 mt-1">AI Score: ${score}/10</div>
        </div>
        <div class="flex flex-col gap-2">
          <a href="${flight.affiliateUrl}" target="_blank" rel="noopener"
            onclick="trackBooking('flight', ${JSON.stringify(flight).replace(/"/g, '&quot;')})"
            class="btn-accent btn-sm text-center">
            <i class="fas fa-external-link-alt mr-1"></i> View Deal
          </a>
          <button onclick="saveTrip('flight', ${JSON.stringify(flight).replace(/"/g, '&quot;')})" class="btn-secondary btn-sm">
            <i class="fas fa-heart mr-1"></i> Save
          </button>
        </div>
      </div>
    </div>
  </div>`;
}

function renderHotelCard(hotel, idx) {
  const minPrice = Math.min(...state.searchResults.map(h => h.pricePerNight));
  const isCheapest = hotel.pricePerNight === minPrice;
  return `
  <div class="result-card mb-3 fade-in" style="animation-delay:${idx*0.05}s">
    <div class="flex flex-col md:flex-row">
      <div class="md:w-56 h-40 md:h-auto bg-gray-200 relative overflow-hidden rounded-l-xl flex-shrink-0">
        ${hotel.image
          ? `<img src="${hotel.image}" alt="${hotel.name}" class="w-full h-full object-cover" onerror="this.style.display='none'">`
          : `<div class="w-full h-full flex items-center justify-center text-4xl">🏨</div>`}
        ${isCheapest ? '<div class="absolute top-2 left-2 cheapest-badge">💰 Best Price</div>' : ''}
      </div>
      <div class="flex-1 p-5">
        <div class="flex flex-col md:flex-row justify-between gap-3">
          <div class="flex-1">
            <div class="flex items-start gap-3 mb-2">
              <div>
                <h3 class="font-bold text-lg text-gray-900">${hotel.name}</h3>
                <div class="text-sm text-gray-500"><i class="fas fa-map-marker-alt mr-1 text-blue-500"></i>${hotel.city}, ${hotel.country}</div>
                <div class="flex items-center gap-2 mt-1">
                  <span class="text-sm">${stars(hotel.starRating)}</span>
                  ${hotel.guestRating ? `
                  <span class="badge badge-blue ml-1">${hotel.guestRating.toFixed(1)} ⭐</span>
                  <span class="text-xs text-gray-400">${hotel.reviewCount?.toLocaleString()} reviews</span>` : ''}
                </div>
              </div>
            </div>
            <div class="flex flex-wrap gap-2 mt-2">
              ${(hotel.amenities || []).slice(0, 6).map(a =>
                `<span class="badge badge-gray text-xs">${a}</span>`
              ).join('')}
            </div>
            ${hotel.cancellationPolicy ? `
            <div class="mt-2 text-xs ${hotel.refundable ? 'text-green-600' : 'text-red-500'}">
              <i class="fas fa-${hotel.refundable ? 'check' : 'times'}-circle mr-1"></i>${hotel.cancellationPolicy}
            </div>` : ''}
          </div>
          <div class="md:text-right flex md:flex-col items-center md:items-end justify-between gap-3">
            <div>
              <div class="price-tag">${fmtPrice(hotel.pricePerNight, hotel.currency)}</div>
              <div class="price-sub">per night · ${hotel.nights} night${hotel.nights !== 1 ? 's' : ''}</div>
              <div class="text-sm font-semibold text-gray-600 mt-1">Total: ${fmtPrice(hotel.totalPrice, hotel.currency)}</div>
              <span class="provider-badge mt-2 inline-flex">${hotel.provider}</span>
            </div>
            <div class="flex flex-col gap-2">
              <a href="${hotel.affiliateUrl}" target="_blank" rel="noopener"
                onclick="trackBooking('hotel', ${JSON.stringify(hotel).replace(/"/g, '&quot;')})"
                class="btn-accent btn-sm text-center">
                <i class="fas fa-external-link-alt mr-1"></i> View Deal
              </a>
              <button onclick="saveTrip('hotel', ${JSON.stringify(hotel).replace(/"/g, '&quot;')})" class="btn-secondary btn-sm">
                <i class="fas fa-heart mr-1"></i> Save
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function renderCarCard(car, idx) {
  return `
  <div class="result-card p-5 mb-3 fade-in" style="animation-delay:${idx*0.05}s">
    <div class="flex flex-col md:flex-row justify-between gap-4">
      <div class="flex items-start gap-4">
        <div class="w-32 h-20 bg-gray-100 rounded-lg flex items-center justify-center text-4xl flex-shrink-0">🚗</div>
        <div>
          <h3 class="font-bold text-lg text-gray-900">${car.carName}</h3>
          <div class="flex gap-2 flex-wrap mt-1">
            <span class="badge badge-blue">${car.carCategory}</span>
            <span class="badge badge-gray">${car.transmission}</span>
            ${car.freeCancel ? '<span class="badge badge-green">Free Cancel</span>' : ''}
          </div>
          <div class="flex gap-4 mt-3 text-sm text-gray-600">
            <span><i class="fas fa-users mr-1"></i>${car.seats} seats</span>
            <span><i class="fas fa-suitcase mr-1"></i>${car.bags} bags</span>
            <span><i class="fas fa-door-closed mr-1"></i>${car.doors} doors</span>
            <span><i class="fas fa-gas-pump mr-1"></i>${car.fuelType || 'Petrol'}</span>
          </div>
          <div class="flex flex-wrap gap-2 mt-2">
            ${car.features.map(f => `<span class="badge badge-gray text-xs">${f}</span>`).join('')}
          </div>
          <div class="mt-2 text-sm text-gray-500">
            Provider: <strong>${car.provider}</strong>
          </div>
        </div>
      </div>
      <div class="md:text-right flex md:flex-col items-center md:items-end justify-between gap-3">
        <div>
          <div class="price-tag">${fmtPrice(car.pricePerDay, car.currency)}</div>
          <div class="price-sub">per day · ${car.totalDays} day${car.totalDays !== 1 ? 's' : ''}</div>
          <div class="text-sm font-semibold text-gray-600 mt-1">Total: ${fmtPrice(car.totalPrice, car.currency)}</div>
        </div>
        <div class="flex flex-col gap-2">
          <a href="${car.affiliateUrl}" target="_blank" rel="noopener"
            onclick="trackBooking('car', ${JSON.stringify(car).replace(/"/g, '&quot;')})"
            class="btn-accent btn-sm text-center">
            <i class="fas fa-external-link-alt mr-1"></i> Book Now
          </a>
          <button onclick="saveTrip('car', ${JSON.stringify(car).replace(/"/g, '&quot;')})" class="btn-secondary btn-sm">
            <i class="fas fa-heart mr-1"></i> Save
          </button>
        </div>
      </div>
    </div>
  </div>`;
}

function renderCruiseCard(cruise, idx) {
  return `
  <div class="result-card mb-3 fade-in" style="animation-delay:${idx*0.05}s">
    <div class="flex flex-col md:flex-row">
      <div class="md:w-56 h-40 md:h-auto bg-blue-100 relative overflow-hidden rounded-l-xl flex-shrink-0 flex items-center justify-center">
        <div class="text-6xl">🚢</div>
      </div>
      <div class="flex-1 p-5">
        <div class="flex flex-col md:flex-row justify-between gap-3">
          <div class="flex-1">
            <h3 class="font-bold text-lg text-gray-900">${cruise.shipName}</h3>
            <div class="text-sm text-gray-500 mb-2">${cruise.cruiseLine}</div>
            <div class="flex flex-wrap gap-2 mb-3">
              <span class="badge badge-blue"><i class="fas fa-map-marker-alt mr-1"></i>${cruise.destination}</span>
              <span class="badge badge-purple">${cruise.duration} nights</span>
              <span class="badge badge-gray">Departs: ${cruise.departurePort}</span>
              <span class="badge badge-orange">${cruise.cabinType}</span>
            </div>
            <div class="text-xs text-gray-500 mb-2">
              <i class="fas fa-calendar mr-1"></i>${fmtDate(cruise.departDate)} - ${fmtDate(cruise.returnDate)}
            </div>
            <div class="flex flex-wrap gap-2">
              ${cruise.amenities.slice(0,5).map(a => `<span class="badge badge-gray text-xs">${a}</span>`).join('')}
            </div>
            ${cruise.guestRating ? `
            <div class="flex items-center gap-2 mt-2">
              <span class="badge badge-blue">${cruise.guestRating.toFixed(1)} ⭐</span>
              <span class="text-xs text-gray-400">${cruise.reviewCount?.toLocaleString()} reviews</span>
            </div>` : ''}
          </div>
          <div class="md:text-right flex md:flex-col items-center md:items-end justify-between gap-3">
            <div>
              <div class="price-tag">${fmtPrice(cruise.pricePerPerson, cruise.currency)}</div>
              <div class="price-sub">per person</div>
              <div class="text-sm font-semibold text-gray-600 mt-1">Total: ${fmtPrice(cruise.totalPrice, cruise.currency)}</div>
            </div>
            <div class="flex flex-col gap-2">
              <a href="${cruise.affiliateUrl}" target="_blank" rel="noopener"
                onclick="trackBooking('cruise', ${JSON.stringify(cruise).replace(/"/g, '&quot;')})"
                class="btn-accent btn-sm text-center">
                <i class="fas fa-external-link-alt mr-1"></i> View Cruise
              </a>
              <button onclick="saveTrip('cruise', ${JSON.stringify(cruise).replace(/"/g, '&quot;')})" class="btn-secondary btn-sm">
                <i class="fas fa-heart mr-1"></i> Save
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function renderPackageCard(pkg, idx) {
  return `
  <div class="result-card mb-3 fade-in" style="animation-delay:${idx*0.05}s">
    <div class="flex flex-col md:flex-row">
      <div class="md:w-56 h-40 md:h-auto bg-gradient-to-br from-blue-400 to-purple-500 relative overflow-hidden rounded-l-xl flex-shrink-0 flex items-center justify-center">
        <div class="text-5xl">🌍</div>
        ${pkg.savings ? `<div class="absolute top-2 left-2 bg-red-500 text-white text-xs font-bold px-2 py-1 rounded-lg">Save ${fmtPrice(pkg.savings)}</div>` : ''}
      </div>
      <div class="flex-1 p-5">
        <div class="flex flex-col md:flex-row justify-between gap-3">
          <div class="flex-1">
            <h3 class="font-bold text-lg text-gray-900">${pkg.title}</h3>
            <div class="text-sm text-gray-500 mb-2">
              <i class="fas fa-map-marker-alt mr-1 text-blue-500"></i>${pkg.destination}
              <span class="mx-2">·</span>
              <i class="fas fa-calendar mr-1"></i>${pkg.duration} nights
              <span class="mx-2">·</span>
              <i class="fas fa-users mr-1"></i>${pkg.adults} guests
            </div>
            <div class="flex flex-wrap gap-2 mb-3">
              ${pkg.includes.map(inc => `<span class="badge badge-green text-xs"><i class="fas fa-check mr-1"></i>${inc}</span>`).join('')}
            </div>
            <p class="text-sm text-gray-600 line-clamp-2">${pkg.description || ''}</p>
            <div class="mt-2"><span class="provider-badge">${pkg.provider}</span></div>
          </div>
          <div class="md:text-right flex md:flex-col items-center md:items-end justify-between gap-3">
            <div>
              <div class="price-tag">${fmtPrice(pkg.pricePerPerson, pkg.currency)}</div>
              <div class="price-sub">per person</div>
              <div class="text-sm font-semibold text-gray-600 mt-1">Total: ${fmtPrice(pkg.totalPrice, pkg.currency)}</div>
            </div>
            <div class="flex flex-col gap-2">
              <a href="${pkg.affiliateUrl}" target="_blank" rel="noopener"
                onclick="trackBooking('package', ${JSON.stringify(pkg).replace(/"/g, '&quot;')})"
                class="btn-accent btn-sm text-center">
                <i class="fas fa-external-link-alt mr-1"></i> View Package
              </a>
              <button onclick="saveTrip('package', ${JSON.stringify(pkg).replace(/"/g, '&quot;')})" class="btn-secondary btn-sm">
                <i class="fas fa-heart mr-1"></i> Save
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

// ============================================================
// TRACK & SAVE
// ============================================================
async function trackBooking(type, tripData) {
  try {
    await API.post('/bookings', {
      booking_type: type,
      trip_data: tripData,
      amount: tripData.price || tripData.pricePerPerson || tripData.pricePerNight || 0,
      currency: tripData.currency || 'USD',
      affiliate_url: tripData.affiliateUrl,
      provider: tripData.provider
    });
  } catch (_) {}
}

async function saveTrip(type, tripData) {
  if (!state.user) {
    showAuthModal('login');
    showToast('Please login to save trips', 'info');
    return;
  }
  try {
    const title = tripData.name || tripData.title || tripData.carName || tripData.shipName ||
      `${type.charAt(0).toUpperCase() + type.slice(1)}: ${tripData.origin || tripData.destination || tripData.pickupLocation || ''}`;
    await API.post('/user/saved-trips', {
      title,
      trip_type: type,
      trip_data: tripData,
      price: tripData.price || tripData.pricePerPerson || tripData.pricePerNight || 0,
      currency: tripData.currency || 'USD'
    });
    showToast('Trip saved to your wishlist! ❤️', 'success');
  } catch (err) {
    showToast('Failed to save trip', 'error');
  }
}

// ============================================================
// FILTER SIDEBAR
// ============================================================
function renderFilterSidebar() {
  const tab = state.currentTab;
  let filters = '';

  if (tab === 'flights') {
    filters = `
    <div class="filter-section">
      <div class="filter-label">Max Price (per person)</div>
      <input type="range" id="f-maxprice" min="50" max="5000" value="5000" step="50"
        oninput="document.getElementById('f-price-val').textContent='$'+this.value">
      <div class="flex justify-between text-xs text-gray-500 mt-1"><span>$50</span><span id="f-price-val">$5000</span></div>
    </div>
    <div class="filter-section">
      <div class="filter-label">Stops</div>
      ${[['0','Nonstop only'],['1','1 stop or fewer'],['2','2 stops or fewer']].map(([v,l]) => `
      <label class="custom-checkbox"><input type="checkbox" value="${v}" name="stops"> ${l}</label>`).join('')}
    </div>
    <div class="filter-section">
      <div class="filter-label">Cabin Class</div>
      ${[['economy','Economy'],['premium_economy','Premium Economy'],['business','Business'],['first','First Class']].map(([v,l]) => `
      <label class="custom-checkbox"><input type="checkbox" value="${v}" name="cabin"> ${l}</label>`).join('')}
    </div>
    <div class="filter-section">
      <div class="filter-label">Airline</div>
      ${[...new Set(state.searchResults.map(r => r.airline))].slice(0,8).map(a => `
      <label class="custom-checkbox"><input type="checkbox" value="${a}" name="airline"> ${a}</label>`).join('')}
    </div>`;
  } else if (tab === 'hotels' || tab === 'resorts') {
    filters = `
    <div class="filter-section">
      <div class="filter-label">Max Price/Night</div>
      <input type="range" id="f-maxprice" min="20" max="2000" value="2000" step="10"
        oninput="document.getElementById('f-price-val').textContent='$'+this.value">
      <div class="flex justify-between text-xs text-gray-500 mt-1"><span>$20</span><span id="f-price-val">$2000</span></div>
    </div>
    <div class="filter-section">
      <div class="filter-label">Star Rating</div>
      ${[5,4,3,2].map(s => `
      <label class="custom-checkbox"><input type="checkbox" value="${s}" name="stars"> ${stars(s)}</label>`).join('')}
    </div>
    <div class="filter-section">
      <div class="filter-label">Guest Rating</div>
      <div class="flex flex-col gap-2">
        ${[['9','Exceptional (9+)'],['8','Excellent (8+)'],['7','Very Good (7+)'],['6','Good (6+)']].map(([v,l]) => `
        <label class="custom-checkbox"><input type="checkbox" value="${v}" name="grating"> ${l}</label>`).join('')}
      </div>
    </div>
    <div class="filter-section">
      <div class="filter-label">Amenities</div>
      ${['Pool','Spa','Gym','Restaurant','Bar','WiFi','Parking','Beach','Kids Club'].map(a => `
      <label class="custom-checkbox"><input type="checkbox" value="${a}" name="amenity"> ${a}</label>`).join('')}
    </div>`;
  } else if (tab === 'cars') {
    filters = `
    <div class="filter-section">
      <div class="filter-label">Max Price/Day</div>
      <input type="range" id="f-maxprice" min="20" max="500" value="500" step="5"
        oninput="document.getElementById('f-price-val').textContent='$'+this.value">
      <div class="flex justify-between text-xs text-gray-500 mt-1"><span>$20</span><span id="f-price-val">$500</span></div>
    </div>
    <div class="filter-section">
      <div class="filter-label">Car Type</div>
      ${['Economy','Compact','SUV','Luxury','Sports','Minivan','Electric'].map(t => `
      <label class="custom-checkbox"><input type="checkbox" value="${t}" name="cartype"> ${t}</label>`).join('')}
    </div>
    <div class="filter-section">
      <div class="filter-label">Transmission</div>
      ${['Automatic','Manual'].map(t => `
      <label class="custom-checkbox"><input type="checkbox" value="${t}" name="trans"> ${t}</label>`).join('')}
    </div>
    <div class="filter-section">
      <div class="filter-label">Features</div>
      ${['Free Cancel','AC Included','Unlimited Mileage','GPS'].map(f => `
      <label class="custom-checkbox"><input type="checkbox" value="${f}" name="feature"> ${f}</label>`).join('')}
    </div>`;
  }

  return `
  <aside class="w-full md:w-72 flex-shrink-0">
    <div class="bg-white rounded-xl border border-gray-200 p-5 sticky top-20">
      <div class="flex justify-between items-center mb-4">
        <h3 class="font-bold text-gray-800 text-base">Filters</h3>
        <button onclick="clearFilters()" class="text-xs text-blue-500 hover:text-blue-700">Clear all</button>
      </div>
      ${filters}
      <button onclick="applyFilters()" class="btn-primary w-full mt-4">
        <i class="fas fa-filter mr-2"></i>Apply Filters
      </button>
    </div>
  </aside>`;
}

function applyFilters() {
  showToast('Filters applied', 'info');
}

function clearFilters() {
  document.querySelectorAll('input[type=checkbox][name]').forEach(cb => cb.checked = false);
  const range = document.getElementById('f-maxprice');
  if (range) { range.value = range.max; const val = document.getElementById('f-price-val'); if(val) val.textContent = '$' + range.max; }
  showToast('Filters cleared', 'info');
}

// ============================================================
// SORT BAR
// ============================================================
function renderSortBar() {
  const tab = state.currentTab;
  const opts = tab === 'flights'
    ? [['price','Cheapest'],['score','Best Value'],['stops','Fewer Stops'],['duration','Shortest']]
    : tab === 'hotels' || tab === 'resorts'
    ? [['price','Cheapest'],['rating','Top Rated'],['stars','Star Rating'],['recommended','Recommended']]
    : tab === 'cruises'
    ? [['price','Cheapest'],['rating','Top Rated'],['duration','Duration']]
    : tab === 'cars'
    ? [['price','Price'],['category','Category'],['seats','Seats']]
    : [['price','Cheapest'],['savings','Best Savings'],['score','Best Value']];

  return `
  <div class="flex items-center justify-between mb-4 flex-wrap gap-3">
    <div class="text-sm text-gray-500">
      ${state.searchLoading ? 'Searching...' : `<strong>${state.searchResults.length}</strong> results found`}
      ${state.searchMeta?.providers?.length ? `<span class="ml-2 text-xs text-gray-400">from ${state.searchMeta.providers.join(', ')}</span>` : ''}
    </div>
    <div class="flex items-center gap-2 flex-wrap">
      <span class="text-sm text-gray-500 mr-1">Sort:</span>
      ${opts.map(([val,label]) => `
      <button class="sort-btn ${state.sortBy === val ? 'active' : ''}" onclick="setSortBy('${val}')">
        ${label}
      </button>`).join('')}
    </div>
  </div>`;
}

function setSortBy(sortBy) {
  setState({ sortBy });
  const results = [...state.searchResults];
  if (sortBy === 'price') results.sort((a,b) => (a.price || a.pricePerNight || a.pricePerPerson || a.pricePerDay) - (b.price || b.pricePerNight || b.pricePerPerson || b.pricePerDay));
  else if (sortBy === 'score') results.sort((a,b) => (b.score||0) - (a.score||0));
  else if (sortBy === 'rating') results.sort((a,b) => (b.guestRating||0) - (a.guestRating||0));
  else if (sortBy === 'stars') results.sort((a,b) => b.starRating - a.starRating);
  setState({ searchResults: results });
  renderSearchResults();
}

// ============================================================
// PAGE RENDERERS
// ============================================================
function renderNavbar() {
  return `
  <nav class="bg-white border-b border-gray-200 sticky top-0 z-50 shadow-sm">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div class="flex justify-between items-center h-16">
        <div class="flex items-center gap-8">
          <button onclick="navigate('/')" class="flex items-center gap-2 font-bold text-xl text-blue-600 hover:text-blue-700">
            <span class="text-2xl">✈️</span>
            <span class="hidden sm:inline">GlobalDealHunter</span>
          </button>
          <div class="hidden md:flex gap-1">
            ${[['Flights','/search/flights','fa-plane'],['Hotels','/search/hotels','fa-hotel'],['Resorts','/search/resorts','fa-umbrella-beach'],['Cruises','/search/cruises','fa-ship'],['Packages','/search/packages','fa-suitcase'],['Cars','/search/cars','fa-car']].map(([label,path,icon]) => `
            <button onclick="navigate('${path}')" class="nav-link flex items-center gap-1">
              <i class="fas ${icon} text-xs"></i>${label}
            </button>`).join('')}
          </div>
        </div>
        <div class="flex items-center gap-3">
          ${state.user ? `
          <button onclick="navigate('/dashboard')" class="flex items-center gap-2 text-sm font-medium text-gray-700 hover:text-blue-600">
            <div class="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white text-sm font-bold">
              ${state.user.name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <span class="hidden sm:inline">${state.user.name?.split(' ')[0]}</span>
          </button>
          ${state.user.role === 'admin' ? `<button onclick="navigate('/admin')" class="badge badge-purple cursor-pointer">Admin</button>` : ''}
          <button onclick="logout()" class="text-sm text-gray-500 hover:text-red-500 font-medium">
            <i class="fas fa-sign-out-alt"></i>
          </button>
          ` : `
          <button onclick="showAuthModal('login')" class="nav-link font-medium">Sign in</button>
          <button onclick="showAuthModal('register')" class="btn-primary btn-sm">Get Started</button>
          `}
        </div>
      </div>
    </div>
  </nav>`;
}

function renderHomePage() {
  const tabs = [
    { id: 'flights', label: 'Flights', icon: 'fa-plane' },
    { id: 'hotels', label: 'Hotels', icon: 'fa-hotel' },
    { id: 'resorts', label: 'Resorts', icon: 'fa-umbrella-beach' },
    { id: 'cruises', label: 'Cruises', icon: 'fa-ship' },
    { id: 'packages', label: 'Packages', icon: 'fa-suitcase' },
    { id: 'cars', label: 'Car Rentals', icon: 'fa-car' },
  ];
  const currentTab = state.currentTab || 'flights';

  const searchForms = {
    flights: getFlightSearchForm(),
    hotels: getHotelSearchForm(),
    resorts: getHotelSearchForm().replace('id="hotel-dest"', 'id="hotel-dest"').replace('Search Hotels', 'Search Resorts').replace('searchHotels()', 'searchResorts()'),
    cruises: getCruiseSearchForm(),
    packages: getPackageSearchForm(),
    cars: getCarSearchForm()
  };

  return `
  <!-- Hero Section -->
  <section class="hero-gradient text-white py-16 px-4">
    <div class="max-w-5xl mx-auto">
      <div class="text-center mb-10">
        <h1 class="text-4xl md:text-5xl font-extrabold mb-4 leading-tight">
          Find the Best Travel Deals<br>
          <span class="text-yellow-300">All in One Place</span>
        </h1>
        <p class="text-xl text-blue-100 max-w-2xl mx-auto">
          Compare flights, hotels, resorts, cruises & more from 100+ providers instantly. 
          Save up to 40% with our AI-powered deal finder.
        </p>
      </div>
      <!-- Search Tabs -->
      <div class="flex flex-wrap gap-1 search-tabs-wrapper">
        ${tabs.map(t => `
        <button class="search-tab ${currentTab === t.id ? 'active' : ''}" onclick="setHomeTab('${t.id}')">
          <i class="fas ${t.icon}"></i>${t.label}
        </button>`).join('')}
      </div>
      <!-- Search Forms -->
      <div id="home-search-form">
        ${searchForms[currentTab] || searchForms.flights}
      </div>
    </div>
  </section>

  <!-- Trust Indicators -->
  <div class="bg-white border-b border-gray-100 py-4">
    <div class="max-w-7xl mx-auto px-4">
      <div class="flex flex-wrap justify-center gap-8 text-sm text-gray-600">
        <div class="flex items-center gap-2"><i class="fas fa-shield-alt text-green-500"></i>Secure & Encrypted</div>
        <div class="flex items-center gap-2"><i class="fas fa-bolt text-yellow-500"></i>Real-time Prices</div>
        <div class="flex items-center gap-2"><i class="fas fa-robot text-blue-500"></i>AI Best Deal Finder</div>
        <div class="flex items-center gap-2"><i class="fas fa-tags text-red-500"></i>100+ Providers</div>
        <div class="flex items-center gap-2"><i class="fas fa-star text-yellow-500"></i>4.8/5 Rating</div>
      </div>
    </div>
  </div>

  <!-- Features Section -->
  <section class="py-16 px-4 bg-gray-50">
    <div class="max-w-7xl mx-auto">
      <div class="text-center mb-12">
        <h2 class="text-3xl font-extrabold text-gray-900 mb-4">Why Choose GlobalDealHunter?</h2>
        <p class="text-gray-500 text-lg max-w-2xl mx-auto">We aggregate prices from all major travel providers to ensure you always get the best deal.</p>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-8">
        ${[
          { icon: '🤖', title: 'AI Deal Scoring', desc: 'Our algorithm analyzes 50+ factors to score every deal and surface the best value options for your trip.' },
          { icon: '⚡', title: 'Real-time Comparison', desc: 'Prices update instantly from 100+ providers including Amadeus, Travelpayouts, Booking.com, and more.' },
          { icon: '💰', title: 'Price Guarantee', desc: 'We track price history and alert you when prices drop for your saved trips and searches.' },
          { icon: '🛡️', title: 'Secure Booking', desc: 'All bookings are processed through verified providers with end-to-end encryption and fraud protection.' },
          { icon: '📱', title: 'Cross-device Sync', desc: 'Save trips on mobile, book on desktop. Your travel plans sync automatically across all devices.' },
          { icon: '🌍', title: 'Global Coverage', desc: 'Search 500+ airlines, 1M+ hotels, 50+ cruise lines, and car rentals in 190+ countries worldwide.' }
        ].map(f => `
        <div class="bg-white rounded-xl p-6 border border-gray-100 hover:shadow-lg transition-shadow">
          <div class="text-4xl mb-4">${f.icon}</div>
          <h3 class="text-lg font-bold text-gray-900 mb-2">${f.title}</h3>
          <p class="text-gray-500 text-sm leading-relaxed">${f.desc}</p>
        </div>`).join('')}
      </div>
    </div>
  </section>

  <!-- Popular Destinations -->
  <section class="py-16 px-4 bg-white">
    <div class="max-w-7xl mx-auto">
      <div class="flex justify-between items-center mb-8">
        <h2 class="text-2xl font-extrabold text-gray-900">Popular Destinations</h2>
        <button onclick="navigate('/search/flights')" class="text-blue-600 text-sm font-medium hover:underline">View all →</button>
      </div>
      <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        ${[
          { city: 'Paris', emoji: '🗼', country: 'France', price: '$389' },
          { city: 'New York', emoji: '🗽', country: 'USA', price: '$199' },
          { city: 'Tokyo', emoji: '⛩️', country: 'Japan', price: '$549' },
          { city: 'Bali', emoji: '🏝️', country: 'Indonesia', price: '$679' },
          { city: 'Dubai', emoji: '🏙️', country: 'UAE', price: '$449' },
          { city: 'London', emoji: '🎡', country: 'UK', price: '$299' }
        ].map(d => `
        <button onclick="navigate('/search/flights')" class="group bg-gradient-to-br from-blue-50 to-indigo-100 rounded-xl p-4 text-center hover:shadow-lg transition-all hover:-translate-y-1 border border-blue-100">
          <div class="text-4xl mb-2">${d.emoji}</div>
          <div class="font-bold text-gray-900 text-sm">${d.city}</div>
          <div class="text-xs text-gray-500">${d.country}</div>
          <div class="text-blue-600 font-semibold text-sm mt-1">from ${d.price}</div>
        </button>`).join('')}
      </div>
    </div>
  </section>

  <!-- Stats Bar -->
  <section class="py-12 bg-gradient-to-r from-blue-700 to-indigo-800 text-white">
    <div class="max-w-7xl mx-auto px-4">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
        ${[
          { num: '100+', label: 'Travel Providers' },
          { num: '50M+', label: 'Flights Compared' },
          { num: '1.2M+', label: 'Happy Travelers' },
          { num: '$340M+', label: 'Saved on Travel' }
        ].map(s => `
        <div>
          <div class="text-3xl md:text-4xl font-extrabold text-white">${s.num}</div>
          <div class="text-blue-200 mt-1 text-sm">${s.label}</div>
        </div>`).join('')}
      </div>
    </div>
  </section>

  <!-- Footer -->
  ${renderFooter()}`;
}

function renderSearchResults() {
  const app = document.getElementById('app');
  if (!app) return;
  const tab = state.currentTab;
  const results = state.searchResults;
  const isLoading = state.searchLoading;

  let cards = '';
  if (isLoading) {
    cards = skeletonCards(6);
  } else if (results.length === 0 && !isLoading) {
    cards = `
    <div class="bg-white rounded-xl border border-gray-200 p-12 text-center">
      <div class="text-6xl mb-4">🔍</div>
      <h3 class="text-xl font-bold text-gray-700 mb-2">No results found</h3>
      <p class="text-gray-500">Try adjusting your search criteria or dates</p>
    </div>`;
  } else {
    cards = results.map((r, i) => {
      if (tab === 'flights') return renderFlightCard(r, i);
      if (tab === 'hotels' || tab === 'resorts') return renderHotelCard(r, i);
      if (tab === 'cars') return renderCarCard(r, i);
      if (tab === 'cruises') return renderCruiseCard(r, i);
      if (tab === 'packages') return renderPackageCard(r, i);
      return renderHotelCard(r, i);
    }).join('');
  }

  const icons = { flights:'fa-plane', hotels:'fa-hotel', resorts:'fa-umbrella-beach', cruises:'fa-ship', packages:'fa-suitcase', cars:'fa-car' };
  const titles = { flights:'Flight Results', hotels:'Hotel Results', resorts:'Resort Results', cruises:'Cruise Results', packages:'Package Deals', cars:'Car Rental Results' };

  app.innerHTML = `
  ${renderNavbar()}
  <div class="bg-gradient-to-b from-blue-700 to-blue-600 text-white py-8 px-4">
    <div class="max-w-7xl mx-auto">
      <h1 class="text-2xl font-bold mb-1"><i class="fas ${icons[tab] || 'fa-search'} mr-3"></i>${titles[tab] || 'Search Results'}</h1>
      <p class="text-blue-100 text-sm">Comparing prices from multiple providers in real-time</p>
    </div>
  </div>
  <div class="max-w-7xl mx-auto px-4 py-6">
    <div class="flex gap-6">
      ${renderFilterSidebar()}
      <main class="flex-1 min-w-0">
        ${renderSortBar()}
        <div id="results-list">${cards}</div>
        ${!isLoading && results.length > 0 ? `
        <div class="text-center mt-6">
          <button class="btn-secondary" onclick="loadMoreResults()">
            <i class="fas fa-plus mr-2"></i>Load More Results
          </button>
        </div>` : ''}
      </main>
    </div>
  </div>
  ${renderFooter()}`;
}

function loadMoreResults() {
  showToast('Loading more results...', 'info');
}

// ============================================================
// DASHBOARD
// ============================================================
async function renderDashboard() {
  if (!state.user) {
    navigate('/');
    showAuthModal('login');
    return;
  }

  const app = document.getElementById('app');
  app.innerHTML = `${renderNavbar()}<div class="max-w-7xl mx-auto px-4 py-6 text-center"><div class="loader mx-auto mb-4"></div><p>Loading dashboard...</p></div>`;

  try {
    const [tripsRes, bookingsRes] = await Promise.all([
      API.get('/user/saved-trips?perPage=6'),
      API.get('/user/bookings?perPage=5')
    ]);
    setState({ savedTrips: tripsRes.data.data || [], bookings: bookingsRes.data.data || [] });
  } catch (_) {}

  const savedTrips = state.savedTrips;
  const bookings = state.bookings;

  app.innerHTML = `
  ${renderNavbar()}
  <div class="bg-gradient-to-b from-blue-700 to-blue-600 text-white py-10 px-4">
    <div class="max-w-7xl mx-auto">
      <div class="flex items-center gap-4">
        <div class="w-16 h-16 rounded-full bg-white/20 flex items-center justify-center text-3xl font-bold">
          ${state.user.name?.charAt(0)?.toUpperCase() || 'U'}
        </div>
        <div>
          <h1 class="text-2xl font-bold">Welcome back, ${state.user.name?.split(' ')[0]}! 👋</h1>
          <p class="text-blue-100">${state.user.email}</p>
        </div>
      </div>
    </div>
  </div>
  <div class="max-w-7xl mx-auto px-4 py-6">
    <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
      ${[
        { icon: 'fa-heart', label: 'Saved Trips', val: savedTrips.length, color: 'text-red-500', bg: 'bg-red-50' },
        { icon: 'fa-ticket-alt', label: 'Bookings', val: bookings.length, color: 'text-blue-500', bg: 'bg-blue-50' },
        { icon: 'fa-globe', label: 'Countries', val: '12', color: 'text-green-500', bg: 'bg-green-50' },
        { icon: 'fa-coins', label: 'Total Saved', val: '$1,240', color: 'text-yellow-500', bg: 'bg-yellow-50' }
      ].map(s => `
      <div class="stat-card">
        <div class="flex items-center gap-3">
          <div class="${s.bg} p-3 rounded-lg"><i class="fas ${s.icon} ${s.color} text-lg"></i></div>
          <div>
            <div class="text-2xl font-bold text-gray-900">${s.val}</div>
            <div class="text-xs text-gray-500">${s.label}</div>
          </div>
        </div>
      </div>`).join('')}
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <!-- Saved Trips -->
      <div class="lg:col-span-2">
        <div class="flex justify-between items-center mb-4">
          <h2 class="text-xl font-bold text-gray-900">Saved Trips</h2>
          <button onclick="navigate('/search/flights')" class="text-blue-600 text-sm font-medium hover:underline">+ Find New Trips</button>
        </div>
        ${savedTrips.length === 0 ? `
        <div class="bg-white rounded-xl border border-gray-200 p-8 text-center">
          <div class="text-4xl mb-3">🗺️</div>
          <p class="text-gray-500">No saved trips yet.</p>
          <button onclick="navigate('/')" class="btn-primary mt-4 btn-sm">Start Exploring</button>
        </div>` :
        savedTrips.map(t => `
        <div class="result-card p-4 mb-3">
          <div class="flex justify-between items-start">
            <div>
              <div class="font-semibold text-gray-900">${t.title}</div>
              <div class="flex gap-2 mt-1">
                <span class="badge badge-blue">${t.trip_type}</span>
                <span class="text-xs text-gray-400">${fmtDate(t.created_at)}</span>
              </div>
            </div>
            <div class="text-right">
              ${t.price ? `<div class="font-bold text-blue-600">${fmtPrice(t.price, t.currency)}</div>` : ''}
              <button onclick="removeSavedTrip('${t.id}')" class="text-xs text-red-400 hover:text-red-600 mt-1">
                <i class="fas fa-trash"></i> Remove
              </button>
            </div>
          </div>
        </div>`).join('')}
      </div>

      <!-- Booking History -->
      <div>
        <h2 class="text-xl font-bold text-gray-900 mb-4">Recent Bookings</h2>
        ${bookings.length === 0 ? `
        <div class="bg-white rounded-xl border border-gray-200 p-8 text-center">
          <div class="text-4xl mb-3">🎫</div>
          <p class="text-gray-500 text-sm">No bookings yet.</p>
        </div>` :
        bookings.map(b => `
        <div class="stat-card mb-3">
          <div class="flex justify-between items-start">
            <div>
              <div class="font-semibold text-gray-800 text-sm">${b.booking_type.charAt(0).toUpperCase() + b.booking_type.slice(1)}</div>
              <div class="text-xs text-gray-400">${fmtDate(b.created_at)}</div>
              ${b.provider ? `<div class="text-xs text-gray-500">via ${b.provider}</div>` : ''}
            </div>
            <div class="text-right">
              <div class="font-bold text-sm text-gray-900">${fmtPrice(b.amount, b.currency)}</div>
              <span class="badge ${b.booking_status === 'confirmed' ? 'badge-green' : b.booking_status === 'pending' ? 'badge-orange' : 'badge-gray'} text-xs">
                ${b.booking_status}
              </span>
            </div>
          </div>
        </div>`).join('')}
      </div>
    </div>
  </div>
  ${renderFooter()}`;
}

async function removeSavedTrip(id) {
  try {
    await API.delete(`/user/saved-trips/${id}`);
    setState({ savedTrips: state.savedTrips.filter(t => t.id !== id) });
    renderDashboard();
    showToast('Trip removed', 'info');
  } catch { showToast('Failed to remove trip', 'error'); }
}

// ============================================================
// ADMIN DASHBOARD
// ============================================================
async function renderAdminDashboard() {
  if (!state.user || state.user.role !== 'admin') {
    navigate('/');
    return;
  }

  const app = document.getElementById('app');
  app.innerHTML = `${renderNavbar()}<div class="max-w-7xl mx-auto px-4 py-6 text-center"><div class="loader mx-auto mb-4"></div><p>Loading admin data...</p></div>`;

  try {
    const res = await API.get('/admin/stats');
    setState({ adminStats: res.data.data });
  } catch (err) {
    showToast('Failed to load admin stats', 'error');
  }

  const stats = state.adminStats;
  if (!stats) return;

  app.innerHTML = `
  ${renderNavbar()}
  <div class="bg-gradient-to-b from-purple-800 to-purple-700 text-white py-8 px-4">
    <div class="max-w-7xl mx-auto">
      <h1 class="text-2xl font-bold"><i class="fas fa-tachometer-alt mr-3"></i>Admin Dashboard</h1>
      <p class="text-purple-200 text-sm">GlobalDealHunter Platform Management</p>
    </div>
  </div>
  <div class="max-w-7xl mx-auto px-4 py-6">
    <!-- Overview Stats -->
    <div class="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
      ${[
        { icon: 'fa-users', label: 'Total Users', val: stats.overview.totalUsers?.toLocaleString(), color: 'text-blue-500', bg: 'bg-blue-50' },
        { icon: 'fa-ticket-alt', label: 'Total Bookings', val: stats.overview.totalBookings?.toLocaleString(), color: 'text-green-500', bg: 'bg-green-50' },
        { icon: 'fa-dollar-sign', label: 'Revenue', val: fmtPrice(stats.overview.totalRevenue || 0), color: 'text-yellow-500', bg: 'bg-yellow-50' },
        { icon: 'fa-percentage', label: 'Commission', val: fmtPrice(stats.overview.totalCommission || 0), color: 'text-purple-500', bg: 'bg-purple-50' },
        { icon: 'fa-search', label: 'Total Searches', val: stats.overview.totalSearches?.toLocaleString(), color: 'text-orange-500', bg: 'bg-orange-50' }
      ].map(s => `
      <div class="stat-card">
        <div class="flex items-center gap-3">
          <div class="${s.bg} p-3 rounded-lg"><i class="fas ${s.icon} ${s.color} text-lg"></i></div>
          <div>
            <div class="text-xl font-bold text-gray-900">${s.val}</div>
            <div class="text-xs text-gray-500">${s.label}</div>
          </div>
        </div>
      </div>`).join('')}
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
      <!-- API Usage -->
      <div class="bg-white rounded-xl border border-gray-200 p-5">
        <h3 class="font-bold text-gray-900 mb-4"><i class="fas fa-code mr-2 text-blue-500"></i>API Usage Stats</h3>
        ${(stats.apiUsage || []).length === 0 ? '<p class="text-gray-400 text-sm">No API calls recorded yet</p>' :
        `<div class="overflow-x-auto"><table class="w-full text-sm">
          <thead><tr class="text-left text-gray-500 border-b"><th class="pb-2">API</th><th class="pb-2">Calls</th><th class="pb-2">Avg RT</th><th class="pb-2">Errors</th></tr></thead>
          <tbody>
          ${(stats.apiUsage || []).map(a => `
          <tr class="border-b border-gray-50 hover:bg-gray-50">
            <td class="py-2 font-medium">${a.api_name}</td>
            <td class="py-2">${a.cnt?.toLocaleString()}</td>
            <td class="py-2">${a.avg_rt ? Math.round(a.avg_rt) + 'ms' : 'N/A'}</td>
            <td class="py-2 ${a.errors > 0 ? 'text-red-500' : 'text-green-600'}">${a.errors || 0}</td>
          </tr>`).join('')}
          </tbody>
        </table></div>`}
      </div>

      <!-- Bookings by Type -->
      <div class="bg-white rounded-xl border border-gray-200 p-5">
        <h3 class="font-bold text-gray-900 mb-4"><i class="fas fa-chart-pie mr-2 text-green-500"></i>Bookings by Type</h3>
        ${(stats.bookingsByType || []).length === 0 ? '<p class="text-gray-400 text-sm">No bookings yet</p>' :
        `<div class="space-y-3">
        ${(stats.bookingsByType || []).map(b => `
        <div class="flex items-center justify-between">
          <span class="text-sm font-medium capitalize">${b.booking_type}</span>
          <div class="flex items-center gap-3">
            <span class="text-xs text-gray-500">${b.cnt} bookings</span>
            <span class="font-semibold text-sm">${fmtPrice(b.revenue || 0)}</span>
          </div>
        </div>
        <div class="w-full bg-gray-100 rounded-full h-2">
          <div class="bg-blue-500 h-2 rounded-full" style="width: ${Math.min(100, (b.cnt / (stats.overview.totalBookings || 1)) * 100)}%"></div>
        </div>`).join('')}
        </div>`}
      </div>
    </div>

    <!-- Recent Bookings -->
    <div class="bg-white rounded-xl border border-gray-200 p-5 mb-6">
      <div class="flex justify-between items-center mb-4">
        <h3 class="font-bold text-gray-900"><i class="fas fa-ticket-alt mr-2 text-orange-500"></i>Recent Bookings</h3>
        <span class="text-xs text-gray-400">Last 10</span>
      </div>
      ${(stats.recentBookings || []).length === 0 ? '<p class="text-gray-400 text-sm">No recent bookings</p>' :
      `<div class="overflow-x-auto"><table class="w-full text-sm">
        <thead><tr class="text-left text-gray-500 border-b"><th class="pb-2">User</th><th class="pb-2">Type</th><th class="pb-2">Amount</th><th class="pb-2">Status</th><th class="pb-2">Date</th></tr></thead>
        <tbody>
        ${stats.recentBookings.map(b => `
        <tr class="border-b border-gray-50 hover:bg-gray-50">
          <td class="py-2">${b.email || 'Guest'}</td>
          <td class="py-2 capitalize">${b.booking_type}</td>
          <td class="py-2 font-semibold">${fmtPrice(b.amount, b.currency)}</td>
          <td class="py-2"><span class="badge ${b.booking_status === 'confirmed' ? 'badge-green' : 'badge-orange'}">${b.booking_status}</span></td>
          <td class="py-2 text-gray-400">${fmtDate(b.created_at)}</td>
        </tr>`).join('')}
        </tbody>
      </table></div>`}
    </div>

    <!-- Search by Type -->
    <div class="bg-white rounded-xl border border-gray-200 p-5">
      <h3 class="font-bold text-gray-900 mb-4"><i class="fas fa-chart-bar mr-2 text-blue-500"></i>Search Activity by Type</h3>
      <div class="flex flex-wrap gap-4">
        ${(stats.searchByType || []).map(s => `
        <div class="bg-gray-50 rounded-lg p-4 flex items-center gap-3">
          <span class="text-2xl">${{flight:'✈️',hotel:'🏨',resort:'🌴',cruise:'🚢',package:'📦',car:'🚗'}[s.search_type] || '🔍'}</span>
          <div>
            <div class="font-bold text-gray-900">${s.cnt?.toLocaleString()}</div>
            <div class="text-xs text-gray-500 capitalize">${s.search_type} searches</div>
          </div>
        </div>`).join('')}
      </div>
    </div>
  </div>
  ${renderFooter()}`;
}

// ============================================================
// AUTH MODAL
// ============================================================
function showAuthModal(mode = 'login') {
  const loginForm = `
  <div class="p-8">
    <div class="text-center mb-6">
      <div class="text-4xl mb-2">✈️</div>
      <h2 class="text-2xl font-bold text-gray-900">Welcome back</h2>
      <p class="text-gray-500 text-sm mt-1">Sign in to access your saved trips</p>
    </div>
    <div class="mb-4">
      <label class="block text-sm font-medium text-gray-700 mb-1">Email</label>
      <input id="auth-email" type="email" class="search-input" placeholder="your@email.com">
    </div>
    <div class="mb-6">
      <label class="block text-sm font-medium text-gray-700 mb-1">Password</label>
      <input id="auth-password" type="password" class="search-input" placeholder="••••••••" onkeydown="if(event.key==='Enter')doLogin()">
    </div>
    <button onclick="doLogin()" id="login-btn" class="btn-primary w-full btn-lg mb-4">
      <i class="fas fa-sign-in-alt mr-2"></i>Sign In
    </button>
    <div class="relative my-4"><div class="border-t border-gray-200"></div><span class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white px-3 text-xs text-gray-400">OR</span></div>
    <div id="google-signin-btn" class="w-full mb-4"></div>
    <p class="text-center text-sm text-gray-500">
      Don't have an account? 
      <button onclick="switchAuthMode('register')" class="text-blue-600 font-semibold hover:underline">Sign up free</button>
    </p>
  </div>`;

  const registerForm = `
  <div class="p-8">
    <div class="text-center mb-6">
      <div class="text-4xl mb-2">✈️</div>
      <h2 class="text-2xl font-bold text-gray-900">Create account</h2>
      <p class="text-gray-500 text-sm mt-1">Join millions of smart travelers</p>
    </div>
    <div class="mb-4">
      <label class="block text-sm font-medium text-gray-700 mb-1">Full Name</label>
      <input id="auth-name" type="text" class="search-input" placeholder="John Doe">
    </div>
    <div class="mb-4">
      <label class="block text-sm font-medium text-gray-700 mb-1">Email</label>
      <input id="auth-email" type="email" class="search-input" placeholder="your@email.com">
    </div>
    <div class="mb-6">
      <label class="block text-sm font-medium text-gray-700 mb-1">Password <span class="text-gray-400 font-normal">(min 8 chars)</span></label>
      <input id="auth-password" type="password" class="search-input" placeholder="••••••••" onkeydown="if(event.key==='Enter')doRegister()">
    </div>
    <button onclick="doRegister()" id="register-btn" class="btn-primary w-full btn-lg mb-4">
      <i class="fas fa-user-plus mr-2"></i>Create Account
    </button>
    <p class="text-center text-xs text-gray-400 mb-4">By signing up, you agree to our Terms of Service and Privacy Policy</p>
    <p class="text-center text-sm text-gray-500">
      Already have an account? 
      <button onclick="switchAuthMode('login')" class="text-blue-600 font-semibold hover:underline">Sign in</button>
    </p>
  </div>`;

  showModal(`
  <div class="relative">
    <button onclick="closeModal()" class="absolute top-4 right-4 text-gray-400 hover:text-gray-600 text-xl z-10">
      <i class="fas fa-times"></i>
    </button>
    <div id="auth-form-content">
      ${mode === 'login' ? loginForm : registerForm}
    </div>
  </div>`);
}

function switchAuthMode(mode) {
  const content = document.getElementById('auth-form-content');
  if (content) {
    const tmpDiv = document.createElement('div');
    tmpDiv.innerHTML = mode === 'login' ? `<div class="p-8">
      <div class="text-center mb-6">
        <div class="text-4xl mb-2">✈️</div>
        <h2 class="text-2xl font-bold text-gray-900">Welcome back</h2>
        <p class="text-gray-500 text-sm mt-1">Sign in to access your saved trips</p>
      </div>
      <div class="mb-4"><label class="block text-sm font-medium text-gray-700 mb-1">Email</label><input id="auth-email" type="email" class="search-input" placeholder="your@email.com"></div>
      <div class="mb-6"><label class="block text-sm font-medium text-gray-700 mb-1">Password</label><input id="auth-password" type="password" class="search-input" placeholder="••••••••" onkeydown="if(event.key==='Enter')doLogin()"></div>
      <button onclick="doLogin()" class="btn-primary w-full btn-lg mb-4"><i class="fas fa-sign-in-alt mr-2"></i>Sign In</button>
      <p class="text-center text-sm text-gray-500">Don't have an account? <button onclick="switchAuthMode('register')" class="text-blue-600 font-semibold hover:underline">Sign up free</button></p>
    </div>` : `<div class="p-8">
      <div class="text-center mb-6">
        <div class="text-4xl mb-2">✈️</div>
        <h2 class="text-2xl font-bold text-gray-900">Create account</h2>
      </div>
      <div class="mb-4"><label class="block text-sm font-medium text-gray-700 mb-1">Full Name</label><input id="auth-name" type="text" class="search-input" placeholder="John Doe"></div>
      <div class="mb-4"><label class="block text-sm font-medium text-gray-700 mb-1">Email</label><input id="auth-email" type="email" class="search-input" placeholder="your@email.com"></div>
      <div class="mb-6"><label class="block text-sm font-medium text-gray-700 mb-1">Password</label><input id="auth-password" type="password" class="search-input" placeholder="••••••••" onkeydown="if(event.key==='Enter')doRegister()"></div>
      <button onclick="doRegister()" class="btn-primary w-full btn-lg mb-4"><i class="fas fa-user-plus mr-2"></i>Create Account</button>
      <p class="text-center text-sm text-gray-500">Already have an account? <button onclick="switchAuthMode('login')" class="text-blue-600 font-semibold hover:underline">Sign in</button></p>
    </div>`;
    content.innerHTML = tmpDiv.innerHTML;
  }
}

async function doLogin() {
  const email = document.getElementById('auth-email')?.value;
  const password = document.getElementById('auth-password')?.value;
  const btn = document.getElementById('login-btn');
  if (!email || !password) { showToast('Please fill in all fields', 'error'); return; }
  if (btn) { btn.disabled = true; btn.innerHTML = '<div class="loader inline-block w-5 h-5 border-2 mr-2"></div>Signing in...'; }
  try {
    await login(email, password);
    closeModal();
    showToast(`Welcome back, ${state.user.name}! ✈️`, 'success');
    renderApp();
  } catch (err) {
    showToast(err.message || 'Login failed', 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-sign-in-alt mr-2"></i>Sign In'; }
  }
}

async function doRegister() {
  const name = document.getElementById('auth-name')?.value;
  const email = document.getElementById('auth-email')?.value;
  const password = document.getElementById('auth-password')?.value;
  const btn = document.getElementById('register-btn');
  if (!name || !email || !password) { showToast('Please fill in all fields', 'error'); return; }
  if (btn) { btn.disabled = true; btn.innerHTML = '<div class="loader inline-block w-5 h-5 border-2 mr-2"></div>Creating account...'; }
  try {
    await register(email, name, password);
    closeModal();
    showToast(`Welcome to GlobalDealHunter, ${state.user.name}! 🎉`, 'success');
    renderApp();
  } catch (err) {
    showToast(err.message || 'Registration failed', 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-user-plus mr-2"></i>Create Account'; }
  }
}

// ============================================================
// HOME TAB SWITCHER
// ============================================================
function setHomeTab(tabId) {
  setState({ currentTab: tabId });
  const forms = {
    flights: getFlightSearchForm(),
    hotels: getHotelSearchForm(),
    resorts: getHotelSearchForm().replace('Search Hotels', 'Search Resorts').replace('onclick="searchHotels()"', 'onclick="searchResorts()"'),
    cruises: getCruiseSearchForm(),
    packages: getPackageSearchForm(),
    cars: getCarSearchForm()
  };
  const formEl = document.getElementById('home-search-form');
  if (formEl) formEl.innerHTML = forms[tabId] || forms.flights;

  // Update tab buttons
  document.querySelectorAll('.search-tab').forEach(btn => {
    btn.classList.toggle('active', btn.textContent.trim().toLowerCase().startsWith(tabId));
  });
}

async function searchResorts() {
  const dest = document.getElementById('hotel-dest')?.value?.trim();
  const checkIn = document.getElementById('hotel-checkin')?.value;
  const checkOut = document.getElementById('hotel-checkout')?.value;
  const adults = document.getElementById('hotel-adults')?.value || '2';
  if (!dest || !checkIn || !checkOut) { showToast('Please fill in all fields', 'error'); return; }

  navigate('/search/resorts');
  setState({ searchLoading: true, searchResults: [], currentTab: 'resorts', filters: { destination: dest, checkIn, checkOut, adults } });
  renderSearchResults();

  try {
    const res = await API.get('/search/resorts', { params: { destination: dest, checkIn, checkOut, adults } });
    setState({ searchResults: res.data.data || [], searchMeta: res.data.meta, searchLoading: false });
  } catch { setState({ searchLoading: false }); showToast('Search failed', 'error'); }
  renderSearchResults();
}

// ============================================================
// FOOTER
// ============================================================
function renderFooter() {
  return `
  <footer class="bg-gray-900 text-gray-400 py-12 mt-12">
    <div class="max-w-7xl mx-auto px-4">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-8 mb-8">
        <div class="col-span-2 md:col-span-1">
          <div class="flex items-center gap-2 text-white font-bold text-xl mb-4">
            <span>✈️</span> GlobalDealHunter
          </div>
          <p class="text-sm leading-relaxed">Compare travel deals from 100+ providers. Flights, hotels, cruises, cars and more.</p>
          <div class="flex gap-3 mt-4">
            ${['fa-facebook-f','fa-twitter','fa-instagram','fa-linkedin-in'].map(i => `
            <a href="#" class="w-9 h-9 bg-gray-800 rounded-full flex items-center justify-center hover:bg-blue-600 transition-colors">
              <i class="fab ${i} text-sm"></i>
            </a>`).join('')}
          </div>
        </div>
        <div>
          <h4 class="text-white font-semibold mb-4">Search</h4>
          <ul class="space-y-2 text-sm">
            ${[['Flights','/search/flights'],['Hotels','/search/hotels'],['Resorts','/search/resorts'],['Cruises','/search/cruises'],['Packages','/search/packages'],['Car Rentals','/search/cars']].map(([l,p]) => `
            <li><button onclick="navigate('${p}')" class="hover:text-white transition-colors">${l}</button></li>`).join('')}
          </ul>
        </div>
        <div>
          <h4 class="text-white font-semibold mb-4">Company</h4>
          <ul class="space-y-2 text-sm">
            ${['About Us','How It Works','Affiliate Program','Press','Careers','Contact'].map(l => `
            <li><a href="#" class="hover:text-white transition-colors">${l}</a></li>`).join('')}
          </ul>
        </div>
        <div>
          <h4 class="text-white font-semibold mb-4">Legal</h4>
          <ul class="space-y-2 text-sm">
            ${['Privacy Policy','Terms of Service','Cookie Policy','GDPR','Accessibility','Sitemap'].map(l => `
            <li><a href="#" class="hover:text-white transition-colors">${l}</a></li>`).join('')}
          </ul>
        </div>
      </div>
      <div class="border-t border-gray-800 pt-6 flex flex-col md:flex-row justify-between items-center gap-4 text-xs">
        <p>© 2024 GlobalDealHunter. All rights reserved.</p>
        <div class="flex items-center gap-4">
          <span class="flex items-center gap-1"><i class="fas fa-lock text-green-500"></i> SSL Secured</span>
          <span class="flex items-center gap-1"><i class="fas fa-shield-alt text-blue-500"></i> PCI Compliant</span>
          <span>Powered by Cloudflare ☁️</span>
        </div>
      </div>
    </div>
  </footer>`;
}

// ============================================================
// MAIN ROUTER
// ============================================================
async function renderApp() {
  const path = window.location.pathname;
  const app = document.getElementById('app');
  if (!app) return;

  if (path === '/' || path === '') {
    app.innerHTML = renderNavbar() + renderHomePage();
  } else if (path.startsWith('/search/')) {
    const tab = path.split('/')[2] || 'flights';
    setState({ currentTab: tab });
    if (state.searchResults.length === 0 && !state.searchLoading) {
      app.innerHTML = `
      ${renderNavbar()}
      <div class="hero-gradient text-white py-12 px-4">
        <div class="max-w-5xl mx-auto text-center mb-8">
          <h1 class="text-3xl font-bold mb-3">Search ${tab.charAt(0).toUpperCase() + tab.slice(1)}</h1>
          <p class="text-blue-200">Find the best deals from 100+ providers</p>
        </div>
        <div class="max-w-5xl mx-auto" id="home-search-form">
          ${tab === 'flights' ? getFlightSearchForm() :
            tab === 'hotels' ? getHotelSearchForm() :
            tab === 'resorts' ? getHotelSearchForm().replace('Search Hotels','Search Resorts').replace('onclick="searchHotels()"','onclick="searchResorts()"') :
            tab === 'cruises' ? getCruiseSearchForm() :
            tab === 'cars' ? getCarSearchForm() :
            tab === 'packages' ? getPackageSearchForm() : getFlightSearchForm()}
        </div>
      </div>
      <div class="max-w-7xl mx-auto px-4 py-12 text-center">
        <div class="text-6xl mb-4">${{flights:'✈️',hotels:'🏨',resorts:'🌴',cruises:'🚢',packages:'📦',cars:'🚗'}[tab] || '🔍'}</div>
        <h2 class="text-xl font-semibold text-gray-600">Enter your search criteria above to find the best deals</h2>
      </div>
      ${renderFooter()}`;
    } else {
      renderSearchResults();
    }
  } else if (path === '/dashboard' || path.startsWith('/dashboard/')) {
    await renderDashboard();
  } else if (path === '/admin' || path.startsWith('/admin/')) {
    await renderAdminDashboard();
  } else if (path === '/login') {
    app.innerHTML = renderNavbar() + renderHomePage();
    setTimeout(() => showAuthModal('login'), 100);
  } else if (path === '/register') {
    app.innerHTML = renderNavbar() + renderHomePage();
    setTimeout(() => showAuthModal('register'), 100);
  } else {
    app.innerHTML = `
    ${renderNavbar()}
    <div class="min-h-screen flex items-center justify-center text-center px-4">
      <div>
        <div class="text-8xl mb-6">🗺️</div>
        <h1 class="text-4xl font-bold text-gray-900 mb-4">Page not found</h1>
        <p class="text-gray-500 mb-6">Looks like you've landed somewhere unknown!</p>
        <button onclick="navigate('/')" class="btn-primary btn-lg">Return Home</button>
      </div>
    </div>`;
  }
}

// ============================================================
// INITIALIZE APP
// ============================================================
async function init() {
  await checkAuth();
  await renderApp();
}

init();
