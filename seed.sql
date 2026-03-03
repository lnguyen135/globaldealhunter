-- GlobalDealHunter Seed Data
-- For local development testing

-- Admin user (password: Admin123!)
INSERT OR IGNORE INTO users (id, email, name, password_hash, role, email_verified, is_active, created_at, updated_at)
VALUES (
  'admin-user-id-001',
  'admin@globaldeal hunter.com',
  'Admin User',
  '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LeAiZ0.xHQpB3lqne',
  'admin',
  1,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

-- Demo user (password: Demo1234!)
INSERT OR IGNORE INTO users (id, email, name, password_hash, role, email_verified, is_active, created_at, updated_at)
VALUES (
  'demo-user-id-001',
  'demo@example.com',
  'Demo Traveler',
  '$2a$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/LeAiZ0.xHQpB3lqne',
  'user',
  1,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

-- Sample saved trips
INSERT OR IGNORE INTO saved_trips (id, user_id, title, trip_type, trip_data, price, currency, is_booked, created_at, updated_at)
VALUES (
  'trip-001',
  'demo-user-id-001',
  'Flight: NYC to Paris',
  'flight',
  '{"airline":"Air France","origin":"JFK","destination":"CDG","price":489,"currency":"USD"}',
  489.00,
  'USD',
  0,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO saved_trips (id, user_id, title, trip_type, trip_data, price, currency, is_booked, created_at, updated_at)
VALUES (
  'trip-002',
  'demo-user-id-001',
  'Hotel: The Grand Palace Paris',
  'hotel',
  '{"name":"The Grand Palace","city":"Paris","pricePerNight":280,"currency":"USD","nights":5}',
  1400.00,
  'USD',
  0,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);

-- Sample bookings
INSERT OR IGNORE INTO bookings (id, user_id, booking_type, trip_data, amount, currency, commission_amount, commission_rate, affiliate_url, provider, payment_status, booking_status, created_at, updated_at)
VALUES (
  'booking-001',
  'demo-user-id-001',
  'flight',
  '{"airline":"American Airlines","origin":"JFK","destination":"LAX","price":320,"currency":"USD"}',
  320.00,
  'USD',
  9.60,
  0.03,
  'https://www.aa.com/',
  'American Airlines',
  'completed',
  'confirmed',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
);
