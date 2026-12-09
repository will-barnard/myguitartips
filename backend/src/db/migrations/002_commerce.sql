-- Commerce: products now (teachers set prices), checkout/orders/fulfillment
-- as schema seams for phase 2 (digital checkout) and phase 3 (physical books).
-- Routes for the unbuilt parts return 501 — see routes/store.js and
-- routes/admin/orders.js.
--
-- International-ready by shape, US-only by data: money carries a currency,
-- zones are keyed by country + regions, addresses carry a country. Going
-- international is new rows plus Stripe Tax registrations, not a migration.

-- What a product unlocks is product_courses — the same for a course, a
-- digital book, a physical book or a bundle (a bundle just lists several).
CREATE TABLE products (
  id                  BIGSERIAL PRIMARY KEY,
  slug                TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  kind                TEXT NOT NULL CHECK (kind IN ('course', 'digital_book', 'physical_book', 'bundle')),
  title               TEXT NOT NULL,
  description         TEXT NOT NULL DEFAULT '',
  price_cents         INTEGER NOT NULL CHECK (price_cents >= 0),
  -- Optional "was" price shown struck through (bundles).
  compare_at_cents    INTEGER CHECK (compare_at_cents IS NULL OR compare_at_cents >= 0),
  currency            TEXT NOT NULL DEFAULT 'usd' CHECK (currency ~ '^[a-z]{3}$'),
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  -- Physical only. Running total of inventory_movements.
  stock_on_hand       INTEGER CHECK (stock_on_hand IS NULL OR stock_on_hand >= 0),
  low_stock_at        INTEGER,
  weight_oz           NUMERIC(8, 2),
  shipping_profile_id BIGINT,                 -- FK below
  -- Stripe Tax product code; chosen in phase 2 from Stripe's list (digital
  -- goods and printed books have different codes and taxability).
  tax_code            TEXT,
  cover_asset_id      UUID REFERENCES assets(id) ON DELETE SET NULL,
  sort                INTEGER NOT NULL DEFAULT 0,
  created_by          BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'physical_book') = (stock_on_hand IS NOT NULL))
);

CREATE TABLE product_courses (
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  course_id  BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, course_id)
);

-- ── Shipping (ported from brew-commerce, country-aware) ────────────────────
CREATE TABLE shipping_zones (
  id         BIGSERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  country    TEXT NOT NULL DEFAULT 'US' CHECK (country ~ '^[A-Z]{2}$'),
  regions    TEXT[] NOT NULL DEFAULT '{}',   -- state/province codes; '{}' = whole country
  sort       INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE shipping_profiles (
  id         BIGSERIAL PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE shipping_profile_rates (
  profile_id            BIGINT NOT NULL REFERENCES shipping_profiles(id) ON DELETE CASCADE,
  zone_id               BIGINT NOT NULL REFERENCES shipping_zones(id) ON DELETE CASCADE,
  first_item_cents      INTEGER NOT NULL CHECK (first_item_cents >= 0),
  additional_item_cents INTEGER NOT NULL CHECK (additional_item_cents >= 0),
  delivery_min_days     INTEGER CHECK (delivery_min_days > 0),
  delivery_max_days     INTEGER CHECK (delivery_max_days > 0),
  PRIMARY KEY (profile_id, zone_id)
);

ALTER TABLE products ADD CONSTRAINT products_shipping_profile_fk
  FOREIGN KEY (shipping_profile_id) REFERENCES shipping_profiles(id) ON DELETE SET NULL;

-- Seed: US zones like brew-commerce, one "Books" profile (Media Mail-ish rates
-- are for the brothers to fill in).
INSERT INTO shipping_zones (name, country, regions, sort) VALUES
  ('Contiguous US', 'US', ARRAY['AL','AZ','AR','CA','CO','CT','DE','DC','FL','GA','ID','IL','IN','IA','KS','KY','LA','ME','MD',
    'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT',
    'VA','WA','WV','WI','WY'], 0),
  ('Alaska & Hawaii', 'US', ARRAY['AK','HI'], 1),
  ('Military (AA/AE/AP)', 'US', ARRAY['AA','AE','AP'], 2);
INSERT INTO shipping_profiles (name) VALUES ('Books');

-- ── Orders (phase 2/3) ────────────────────────────────────────────────────
CREATE TABLE orders (
  id                    BIGSERIAL PRIMARY KEY,
  number                INTEGER NOT NULL UNIQUE,
  user_id               BIGINT REFERENCES users(id) ON DELETE SET NULL,
  email                 TEXT NOT NULL,
  status                TEXT NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'paid', 'fulfilled', 'expired', 'canceled', 'refunded')),
  needs_shipping        BOOLEAN NOT NULL DEFAULT false,
  livemode              BOOLEAN,
  stripe_session_id     TEXT UNIQUE,
  stripe_payment_intent TEXT,
  ship_to               JSONB,               -- {name, address:{line1,line2,city,state,postal_code,country}}
  shipping_zone_id      BIGINT REFERENCES shipping_zones(id) ON DELETE SET NULL,
  subtotal_cents        INTEGER NOT NULL DEFAULT 0,
  shipping_cents        INTEGER NOT NULL DEFAULT 0,
  tax_cents             INTEGER NOT NULL DEFAULT 0,
  total_cents           INTEGER NOT NULL DEFAULT 0,
  refunded_cents        INTEGER NOT NULL DEFAULT 0,
  currency              TEXT NOT NULL DEFAULT 'usd',
  expires_at            TIMESTAMPTZ,
  paid_at               TIMESTAMPTZ,
  flag                  TEXT,
  confirmation_sent_at  TIMESTAMPTZ,
  shipped_email_sent_at TIMESTAMPTZ,
  archived_at           TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE SEQUENCE order_number_seq START 1001 OWNED BY orders.number;
CREATE INDEX orders_status ON orders(status, created_at DESC);
CREATE INDEX orders_user ON orders(user_id);

CREATE TABLE order_items (
  id               BIGSERIAL PRIMARY KEY,
  order_id         BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       BIGINT REFERENCES products(id) ON DELETE SET NULL,
  kind             TEXT NOT NULL,             -- snapshot of products.kind
  title            TEXT NOT NULL,             -- snapshot
  qty              INTEGER NOT NULL CHECK (qty > 0),
  unit_price_cents INTEGER NOT NULL,
  course_ids       BIGINT[] NOT NULL DEFAULT '{}',  -- snapshot of what it unlocks
  shipping_profile_id BIGINT
);
CREATE INDEX order_items_order ON order_items(order_id);

ALTER TABLE entitlements ADD CONSTRAINT entitlements_order_item_fk
  FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE SET NULL;

CREATE TABLE inventory_movements (
  id         BIGSERIAL PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  delta      INTEGER NOT NULL,
  reason     TEXT NOT NULL CHECK (reason IN ('restock', 'sale', 'reserve', 'release', 'adjust')),
  order_id   BIGINT REFERENCES orders(id) ON DELETE SET NULL,
  note       TEXT,
  user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movements_product ON inventory_movements(product_id, created_at DESC);

CREATE TABLE shipments (
  id         BIGSERIAL PRIMARY KEY,
  order_id   BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  carrier    TEXT NOT NULL,
  tracking   TEXT NOT NULL,
  shipped_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  shipped_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE stripe_events (
  event_id     TEXT PRIMARY KEY,
  type         TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
