-- AUCTION ARENA 3D - PostgreSQL / Supabase Schema
-- All monetary values use INTEGER in Lakhs INR (1 Crore = 100 Lakhs; 130 Crore = 13,000 Lakhs)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Original 10 Franchise Definitions
CREATE TABLE IF NOT EXISTS franchises (
  id SMALLINT PRIMARY KEY CHECK (id BETWEEN 0 AND 9),
  code VARCHAR(6) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL UNIQUE,
  city VARCHAR(50) NOT NULL,
  primary_color CHAR(7) NOT NULL,
  secondary_color CHAR(7) NOT NULL,
  emblem_key VARCHAR(40) NOT NULL
);

-- 2. Historical Cricket Players (2016 - 2026)
CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(120) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  nationality VARCHAR(60) NOT NULL,
  is_overseas BOOLEAN NOT NULL DEFAULT FALSE,
  role VARCHAR(8) NOT NULL CHECK (role IN ('BAT', 'BOWL', 'AR', 'WK')),
  batting_style VARCHAR(40),
  bowling_style VARCHAR(40),
  base_price_lakhs INTEGER NOT NULL CHECK (base_price_lakhs > 0),
  photo_url TEXT,
  is_placeholder_stats BOOLEAN NOT NULL DEFAULT TRUE,
  stats_provenance TEXT NOT NULL DEFAULT 'placeholder_unverified',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Season-by-Season Player Statistics (2016 - 2026 inclusive)
CREATE TABLE IF NOT EXISTS player_season_stats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  season_year SMALLINT NOT NULL CHECK (season_year BETWEEN 2016 AND 2026),
  team_code VARCHAR(16),
  matches INTEGER,
  runs INTEGER,
  batting_avg NUMERIC(6, 2),
  strike_rate NUMERIC(6, 2),
  wickets INTEGER,
  economy_rate NUMERIC(5, 2),
  bowling_avg NUMERIC(6, 2),
  auction_price_lakhs INTEGER,
  was_sold BOOLEAN,
  data_status VARCHAR(16) NOT NULL DEFAULT 'placeholder' CHECK (data_status IN ('verified', 'missing', 'placeholder')),
  UNIQUE (player_id, season_year)
);

-- 4. Multiplayer Private Auction Rooms
CREATE TABLE IF NOT EXISTS auction_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_code VARCHAR(12) NOT NULL UNIQUE,
  room_name VARCHAR(80) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'ceremony', 'bidding', 'paused', 'completed')),
  host_participant_id UUID,
  initial_purse_lakhs INTEGER NOT NULL DEFAULT 13000,
  min_squad_size SMALLINT NOT NULL DEFAULT 18,
  max_squad_size SMALLINT NOT NULL DEFAULT 25,
  max_overseas SMALLINT NOT NULL DEFAULT 8,
  bid_timer_seconds SMALLINT NOT NULL DEFAULT 15,
  current_lot_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Participants (Hosts, Franchise Owners, Spectators, AI)
CREATE TABLE IF NOT EXISTS room_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  display_name VARCHAR(50) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('host', 'player', 'spectator')),
  session_token_hash VARCHAR(128) NOT NULL,
  assigned_slot SMALLINT CHECK (assigned_slot BETWEEN 0 AND 9),
  is_connected BOOLEAN NOT NULL DEFAULT TRUE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Room Franchise Ledger (Authoritative Purse & Squad State)
CREATE TABLE IF NOT EXISTS room_franchises (
  room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  slot_index SMALLINT NOT NULL CHECK (slot_index BETWEEN 0 AND 9),
  franchise_id SMALLINT NOT NULL REFERENCES franchises(id),
  participant_id UUID REFERENCES room_participants(id) ON DELETE SET NULL,
  is_ai BOOLEAN NOT NULL DEFAULT TRUE,
  purse_remaining_lakhs INTEGER NOT NULL DEFAULT 13000 CHECK (purse_remaining_lakhs >= 0),
  total_spent_lakhs INTEGER NOT NULL DEFAULT 0 CHECK (total_spent_lakhs >= 0),
  squad_count SMALLINT NOT NULL DEFAULT 0 CHECK (squad_count >= 0),
  overseas_count SMALLINT NOT NULL DEFAULT 0 CHECK (overseas_count >= 0),
  PRIMARY KEY (room_id, slot_index),
  UNIQUE (room_id, franchise_id)
);

-- 7. Ordered Auction Lots per Room
CREATE TABLE IF NOT EXISTS auction_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id),
  lot_order INTEGER NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'active', 'sold', 'unsold')),
  base_price_lakhs INTEGER NOT NULL,
  final_price_lakhs INTEGER,
  winning_slot_index SMALLINT CHECK (winning_slot_index BETWEEN 0 AND 9),
  sold_at TIMESTAMPTZ,
  UNIQUE (room_id, lot_order),
  UNIQUE (room_id, player_id)
);

-- 8. Immutable Authoritative Bid History
CREATE TABLE IF NOT EXISTS bid_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  lot_id UUID NOT NULL REFERENCES auction_lots(id) ON DELETE CASCADE,
  slot_index SMALLINT NOT NULL CHECK (slot_index BETWEEN 0 AND 9),
  amount_lakhs INTEGER NOT NULL CHECK (amount_lakhs > 0),
  sequence_num INTEGER NOT NULL,
  is_ai_bid BOOLEAN NOT NULL DEFAULT FALSE,
  server_timestamp_ms BIGINT NOT NULL,
  UNIQUE (lot_id, sequence_num)
);

-- 9. Scouting Watchlists
CREATE TABLE IF NOT EXISTS watchlists (
  room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES room_participants(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  priority SMALLINT NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  notes VARCHAR(280),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, participant_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_lots_room_status ON auction_lots(room_id, status, lot_order);
CREATE INDEX IF NOT EXISTS idx_bids_lot_seq ON bid_events(lot_id, sequence_num DESC);
CREATE INDEX IF NOT EXISTS idx_stats_player_year ON player_season_stats(player_id, season_year);
