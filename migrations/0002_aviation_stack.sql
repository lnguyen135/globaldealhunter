-- GlobalDealHunter Migration 0002: AviationStack Architecture
-- Airports, Airlines, Routes, Flights, Flight Deals + ingestion tracking

-- ─────────────────────────────────────────────
-- AIRPORTS
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS airports (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  iata_code  TEXT    UNIQUE NOT NULL,
  icao_code  TEXT,
  name       TEXT    NOT NULL,
  city       TEXT    NOT NULL,
  country    TEXT    NOT NULL,
  country_iso2 TEXT,
  timezone   TEXT,
  latitude   REAL,
  longitude  REAL,
  is_active  INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ─────────────────────────────────────────────
-- AIRLINES
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS airlines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  iata_code    TEXT UNIQUE NOT NULL,
  icao_code    TEXT,
  airline_name TEXT NOT NULL,
  country      TEXT,
  country_iso2 TEXT,
  callsign     TEXT,
  is_active    INTEGER DEFAULT 1,
  created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ─────────────────────────────────────────────
-- ROUTES  (origin → destination pairs)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS routes (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  origin_iata         TEXT NOT NULL,
  destination_iata    TEXT NOT NULL,
  origin_city         TEXT,
  destination_city    TEXT,
  is_popular          INTEGER DEFAULT 0,
  avg_duration_mins   INTEGER,
  created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(origin_iata, destination_iata),
  FOREIGN KEY (origin_iata)      REFERENCES airports(iata_code),
  FOREIGN KEY (destination_iata) REFERENCES airports(iata_code)
);

-- ─────────────────────────────────────────────
-- FLIGHTS  (live/scheduled flight data)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flights (
  id               TEXT PRIMARY KEY,          -- <airline_iata>-<flight_num>-<date>
  flight_number    TEXT NOT NULL,
  airline_iata     TEXT NOT NULL,
  airline_name     TEXT,
  route_id         INTEGER,
  origin_iata      TEXT NOT NULL,
  destination_iata TEXT NOT NULL,
  departure_time   DATETIME NOT NULL,
  arrival_time     DATETIME,
  duration_mins    INTEGER,
  status           TEXT DEFAULT 'scheduled'   -- scheduled/active/landed/cancelled/diverted/incident/unknown
                   CHECK(status IN ('scheduled','active','landed','cancelled','diverted','incident','unknown')),
  terminal_dep     TEXT,
  terminal_arr     TEXT,
  gate_dep         TEXT,
  aircraft_type    TEXT,
  aircraft_reg     TEXT,
  is_codeshare     INTEGER DEFAULT 0,
  raw_payload      TEXT,                      -- original JSON from AviationStack (trimmed)
  ingested_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
  last_updated     DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (airline_iata)     REFERENCES airlines(iata_code),
  FOREIGN KEY (origin_iata)      REFERENCES airports(iata_code),
  FOREIGN KEY (destination_iata) REFERENCES airports(iata_code),
  FOREIGN KEY (route_id)         REFERENCES routes(id)
);

-- ─────────────────────────────────────────────
-- FLIGHT DEALS  (scored price deals)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flight_deals (
  id            TEXT PRIMARY KEY,
  route_id      INTEGER NOT NULL,
  airline_iata  TEXT NOT NULL,
  flight_id     TEXT,
  origin_iata   TEXT NOT NULL,
  destination_iata TEXT NOT NULL,
  departure_date  TEXT NOT NULL,            -- YYYY-MM-DD
  price         REAL NOT NULL,
  currency      TEXT DEFAULT 'USD',
  cabin_class   TEXT DEFAULT 'economy',
  seats_avail   INTEGER,
  deal_score    REAL DEFAULT 0,             -- 0-10, higher = better deal
  is_best_deal  INTEGER DEFAULT 0,
  affiliate_url TEXT,
  source        TEXT DEFAULT 'aviationstack',
  discovered_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  expires_at    DATETIME,
  FOREIGN KEY (route_id)       REFERENCES routes(id),
  FOREIGN KEY (airline_iata)   REFERENCES airlines(iata_code),
  FOREIGN KEY (flight_id)      REFERENCES flights(id)
);

-- ─────────────────────────────────────────────
-- INGESTION RUNS  (audit log for cron jobs)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ingestion_runs (
  id              TEXT PRIMARY KEY,
  run_type        TEXT NOT NULL,              -- 'scheduled' | 'manual'
  status          TEXT NOT NULL DEFAULT 'running'
                  CHECK(status IN ('running','completed','failed','partial')),
  routes_fetched  INTEGER DEFAULT 0,
  flights_upserted INTEGER DEFAULT 0,
  flights_skipped  INTEGER DEFAULT 0,
  api_calls_made   INTEGER DEFAULT 0,
  api_errors       INTEGER DEFAULT 0,
  r2_key           TEXT,                      -- path of the raw dump in R2
  error_message    TEXT,
  started_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
  finished_at      DATETIME,
  duration_ms      INTEGER
);

-- ─────────────────────────────────────────────
-- INDEXES
-- ─────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_airports_iata   ON airports(iata_code);
CREATE INDEX IF NOT EXISTS idx_airports_city   ON airports(city);
CREATE INDEX IF NOT EXISTS idx_airlines_iata   ON airlines(iata_code);

CREATE INDEX IF NOT EXISTS idx_routes_origin   ON routes(origin_iata);
CREATE INDEX IF NOT EXISTS idx_routes_dest     ON routes(destination_iata);
CREATE INDEX IF NOT EXISTS idx_routes_pair     ON routes(origin_iata, destination_iata);
CREATE INDEX IF NOT EXISTS idx_routes_popular  ON routes(is_popular);

CREATE INDEX IF NOT EXISTS idx_flights_origin        ON flights(origin_iata);
CREATE INDEX IF NOT EXISTS idx_flights_dest          ON flights(destination_iata);
CREATE INDEX IF NOT EXISTS idx_flights_departure     ON flights(departure_time);
CREATE INDEX IF NOT EXISTS idx_flights_airline       ON flights(airline_iata);
CREATE INDEX IF NOT EXISTS idx_flights_route         ON flights(route_id);
CREATE INDEX IF NOT EXISTS idx_flights_status        ON flights(status);
CREATE INDEX IF NOT EXISTS idx_flights_route_dep     ON flights(origin_iata, destination_iata, departure_time);

CREATE INDEX IF NOT EXISTS idx_deals_route       ON flight_deals(route_id);
CREATE INDEX IF NOT EXISTS idx_deals_price       ON flight_deals(price);
CREATE INDEX IF NOT EXISTS idx_deals_score       ON flight_deals(deal_score DESC);
CREATE INDEX IF NOT EXISTS idx_deals_date        ON flight_deals(departure_date);
CREATE INDEX IF NOT EXISTS idx_deals_origin      ON flight_deals(origin_iata);
CREATE INDEX IF NOT EXISTS idx_deals_dest        ON flight_deals(destination_iata);
CREATE INDEX IF NOT EXISTS idx_deals_best        ON flight_deals(is_best_deal);
CREATE INDEX IF NOT EXISTS idx_deals_expires     ON flight_deals(expires_at);
CREATE INDEX IF NOT EXISTS idx_deals_route_date  ON flight_deals(origin_iata, destination_iata, departure_date, price);

CREATE INDEX IF NOT EXISTS idx_ingestion_status  ON ingestion_runs(status);
CREATE INDEX IF NOT EXISTS idx_ingestion_started ON ingestion_runs(started_at DESC);

-- ─────────────────────────────────────────────
-- SEED DATA: popular airports & airlines
-- ─────────────────────────────────────────────
INSERT OR IGNORE INTO airports (iata_code, icao_code, name, city, country, country_iso2, timezone) VALUES
  ('JFK','KJFK','John F. Kennedy International','New York','United States','US','America/New_York'),
  ('LGA','KLGA','LaGuardia Airport','New York','United States','US','America/New_York'),
  ('EWR','KEWR','Newark Liberty International','Newark','United States','US','America/New_York'),
  ('LAX','KLAX','Los Angeles International','Los Angeles','United States','US','America/Los_Angeles'),
  ('ORD','KORD','OHare International','Chicago','United States','US','America/Chicago'),
  ('ATL','KATL','Hartsfield-Jackson Atlanta International','Atlanta','United States','US','America/New_York'),
  ('DFW','KDFW','Dallas/Fort Worth International','Dallas','United States','US','America/Chicago'),
  ('DEN','KDEN','Denver International','Denver','United States','US','America/Denver'),
  ('SFO','KSFO','San Francisco International','San Francisco','United States','US','America/Los_Angeles'),
  ('SEA','KSEA','Seattle-Tacoma International','Seattle','United States','US','America/Los_Angeles'),
  ('MIA','KMIA','Miami International','Miami','United States','US','America/New_York'),
  ('BOS','KBOS','Logan International','Boston','United States','US','America/New_York'),
  ('LHR','EGLL','Heathrow Airport','London','United Kingdom','GB','Europe/London'),
  ('LGW','EGKK','Gatwick Airport','London','United Kingdom','GB','Europe/London'),
  ('CDG','LFPG','Charles de Gaulle Airport','Paris','France','FR','Europe/Paris'),
  ('AMS','EHAM','Amsterdam Schiphol Airport','Amsterdam','Netherlands','NL','Europe/Amsterdam'),
  ('FRA','EDDF','Frankfurt Airport','Frankfurt','Germany','DE','Europe/Berlin'),
  ('DXB','OMDB','Dubai International','Dubai','United Arab Emirates','AE','Asia/Dubai'),
  ('SIN','WSSS','Singapore Changi Airport','Singapore','Singapore','SG','Asia/Singapore'),
  ('NRT','RJAA','Tokyo Narita International','Tokyo','Japan','JP','Asia/Tokyo'),
  ('HKG','VHHH','Hong Kong International','Hong Kong','China','HK','Asia/Hong_Kong'),
  ('SYD','YSSY','Sydney Kingsford Smith Airport','Sydney','Australia','AU','Australia/Sydney'),
  ('YYZ','CYYZ','Toronto Pearson International','Toronto','Canada','CA','America/Toronto'),
  ('YVR','CYVR','Vancouver International','Vancouver','Canada','CA','America/Vancouver'),
  ('MEX','MMMX','Benito Juarez International','Mexico City','Mexico','MX','America/Mexico_City'),
  ('GRU','SBGR','Guarulhos International','Sao Paulo','Brazil','BR','America/Sao_Paulo'),
  ('MAD','LEMD','Adolfo Suarez Madrid-Barajas','Madrid','Spain','ES','Europe/Madrid'),
  ('BCN','LEBL','Barcelona El Prat Airport','Barcelona','Spain','ES','Europe/Madrid'),
  ('FCO','LIRF','Leonardo da Vinci International','Rome','Italy','IT','Europe/Rome'),
  ('MUC','EDDM','Munich Airport','Munich','Germany','DE','Europe/Berlin');

INSERT OR IGNORE INTO airlines (iata_code, icao_code, airline_name, country, country_iso2) VALUES
  ('AA','AAL','American Airlines','United States','US'),
  ('DL','DAL','Delta Air Lines','United States','US'),
  ('UA','UAL','United Airlines','United States','US'),
  ('WN','SWA','Southwest Airlines','United States','US'),
  ('B6','JBU','JetBlue Airways','United States','US'),
  ('AS','ASA','Alaska Airlines','United States','US'),
  ('NK','NKS','Spirit Airlines','United States','US'),
  ('F9','FFT','Frontier Airlines','United States','US'),
  ('BA','BAW','British Airways','United Kingdom','GB'),
  ('VS','VIR','Virgin Atlantic','United Kingdom','GB'),
  ('AF','AFR','Air France','France','FR'),
  ('KL','KLM','KLM Royal Dutch Airlines','Netherlands','NL'),
  ('LH','DLH','Lufthansa','Germany','DE'),
  ('EK','UAE','Emirates','United Arab Emirates','AE'),
  ('QR','QTR','Qatar Airways','Qatar','QA'),
  ('EY','ETD','Etihad Airways','United Arab Emirates','AE'),
  ('SQ','SIA','Singapore Airlines','Singapore','SG'),
  ('CX','CPA','Cathay Pacific','Hong Kong','HK'),
  ('NH','ANA','All Nippon Airways','Japan','JP'),
  ('JL','JAL','Japan Airlines','Japan','JP'),
  ('AC','ACA','Air Canada','Canada','CA'),
  ('QF','QFA','Qantas','Australia','AU'),
  ('IB','IBE','Iberia','Spain','ES'),
  ('AZ','AZA','ITA Airways','Italy','IT'),
  ('TK','THY','Turkish Airlines','Turkey','TR');

INSERT OR IGNORE INTO routes (origin_iata, destination_iata, origin_city, destination_city, is_popular) VALUES
  ('JFK','LAX','New York','Los Angeles',1),
  ('LAX','JFK','Los Angeles','New York',1),
  ('JFK','LHR','New York','London',1),
  ('LHR','JFK','London','New York',1),
  ('JFK','CDG','New York','Paris',1),
  ('CDG','JFK','Paris','New York',1),
  ('LAX','LHR','Los Angeles','London',1),
  ('LHR','LAX','London','Los Angeles',1),
  ('JFK','MIA','New York','Miami',1),
  ('MIA','JFK','Miami','New York',1),
  ('LAX','SFO','Los Angeles','San Francisco',1),
  ('SFO','LAX','San Francisco','Los Angeles',1),
  ('ORD','LAX','Chicago','Los Angeles',1),
  ('LAX','ORD','Los Angeles','Chicago',1),
  ('JFK','ORD','New York','Chicago',1),
  ('ORD','JFK','Chicago','New York',1),
  ('DXB','LHR','Dubai','London',1),
  ('LHR','DXB','London','Dubai',1),
  ('SIN','LHR','Singapore','London',1),
  ('LHR','SIN','London','Singapore',1),
  ('JFK','NRT','New York','Tokyo',1),
  ('NRT','JFK','Tokyo','New York',1),
  ('LAX','NRT','Los Angeles','Tokyo',1),
  ('NRT','LAX','Tokyo','Los Angeles',1),
  ('JFK','DXB','New York','Dubai',1),
  ('DXB','JFK','Dubai','New York',1),
  ('BOS','LHR','Boston','London',1),
  ('LHR','BOS','London','Boston',1),
  ('SFO','LHR','San Francisco','London',1),
  ('LHR','SFO','London','San Francisco',1);
