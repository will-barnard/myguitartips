-- myguitartips.org core schema: people, curriculum, media, access.
-- Commerce tables are in 002_commerce.sql (phase 2/3 seams).
-- Applied on boot by src/db/migrate.js. Never edit an applied migration —
-- add the next number.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── People ────────────────────────────────────────────────────────────────
-- One table for everyone. Students have no roles; staff roles combine
-- (Evan can be admin AND teacher). The first account created is superadmin.
CREATE TABLE users (
  id                BIGSERIAL PRIMARY KEY,
  email             TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash     TEXT NOT NULL,
  display_name      TEXT NOT NULL DEFAULT '',
  roles             TEXT[] NOT NULL DEFAULT '{}'
                      CHECK (roles <@ ARRAY['superadmin', 'admin', 'teacher']::text[]),
  -- Access grants for an email only attach once the inbox is proven, or
  -- anyone could register as someone else's email and take their course.
  email_verified_at TIMESTAMPTZ,
  disabled_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cookie holds a random token; this holds its hash. ip/user_agent are kept
-- so account sharing can be looked at later if it ever becomes a problem.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   TIMESTAMPTZ NOT NULL,
  ip           TEXT,
  user_agent   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions(user_id);

-- Single-use emailed links. purpose decides what using it does:
--   verify  prove an inbox → attach pending grants
--   reset   set a new password
--   staff   accept a staff invite (data.roles)
--   claim   first visit from an access-grant email: set a password, inbox proven
CREATE TABLE email_tokens (
  token_hash TEXT PRIMARY KEY,
  purpose    TEXT NOT NULL CHECK (purpose IN ('verify', 'reset', 'staff', 'claim')),
  email      TEXT NOT NULL,
  user_id    BIGINT REFERENCES users(id) ON DELETE CASCADE,
  data       JSONB NOT NULL DEFAULT '{}',
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX email_tokens_email ON email_tokens(email, purpose);

-- Public teacher profile. stripe_account_id is the Connect seam for outside
-- creators later; v1 charges go to the site's own Stripe account.
CREATE TABLE teachers (
  user_id           BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name      TEXT NOT NULL,
  bio               TEXT NOT NULL DEFAULT '',
  photo_asset_id    UUID,
  stripe_account_id TEXT,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Media ─────────────────────────────────────────────────────────────────
-- Every file lives in R2. Browsers upload straight to R2 (multipart,
-- presigned); the worker encodes video and resizes images; players get
-- short-lived presigned GETs after an access check.
CREATE TABLE assets (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id    BIGINT,                      -- FK below; null = site-wide (logo, home hero)
  kind         TEXT NOT NULL CHECK (kind IN ('video', 'image', 'pdf')),
  visibility   TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  status       TEXT NOT NULL DEFAULT 'uploading'
                 CHECK (status IN ('uploading', 'processing', 'ready', 'failed')),
  filename     TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT '',    -- defaults from filename; editable
  content_type TEXT NOT NULL,
  bytes        BIGINT NOT NULL CHECK (bytes > 0),
  original_key TEXT NOT NULL UNIQUE,
  upload_id    TEXT,                        -- R2 multipart upload id while uploading
  -- {"1080": {"key","width","height","bytes"}, "720": {...}} for video;
  -- {"1600": {...}, "640": {...}} for images. Empty for PDFs.
  renditions   JSONB NOT NULL DEFAULT '{}',
  poster_key   TEXT,
  width        INTEGER,
  height       INTEGER,
  duration_ms  INTEGER,
  captions_key TEXT,                        -- optional .vtt (seam: upload UI not built yet)
  error        TEXT,
  created_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ,                 -- soft delete; objects purged 30 days later
  purged_at    TIMESTAMPTZ
);
CREATE INDEX assets_course ON assets(course_id, created_at DESC) WHERE deleted_at IS NULL;

-- Postgres-backed queue (FOR UPDATE SKIP LOCKED). Used by the worker for
-- media and by anything else that should retry outside a request.
CREATE TABLE jobs (
  id           BIGSERIAL PRIMARY KEY,
  kind         TEXT NOT NULL,
  payload      JSONB NOT NULL DEFAULT '{}',
  status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts     INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after    TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ,
  last_error   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX jobs_ready ON jobs(status, run_after) WHERE status IN ('queued', 'running');

-- ── Curriculum ────────────────────────────────────────────────────────────
-- Teachers edit chapters (each a JSON list of typed blocks). Publishing
-- copies the whole course into published_snapshot, which is all students
-- ever read — so a half-edited chapter never leaks, and block ids stay
-- stable across publishes so progress survives edits.
CREATE TABLE courses (
  id                   BIGSERIAL PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  title                TEXT NOT NULL,
  subtitle             TEXT NOT NULL DEFAULT '',
  summary              JSONB,                -- rich text doc (see services/richtext.js)
  accent               TEXT NOT NULL DEFAULT 'cyan' CHECK (accent IN ('cyan', 'green', 'yellow', 'pink')),
  cover_asset_id       UUID REFERENCES assets(id) ON DELETE SET NULL,
  promo_video_asset_id UUID REFERENCES assets(id) ON DELETE SET NULL,
  pdf_asset_id         UUID REFERENCES assets(id) ON DELETE SET NULL,
  status               TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  published_snapshot   JSONB,
  published_at         TIMESTAMPTZ,
  draft_changed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  sort                 INTEGER NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE assets ADD CONSTRAINT assets_course_fk FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE teachers ADD CONSTRAINT teachers_photo_fk FOREIGN KEY (photo_asset_id) REFERENCES assets(id) ON DELETE SET NULL;

-- Co-authored books → several teachers per course. Teachers may edit only
-- courses they're on; admins edit all.
CREATE TABLE course_teachers (
  course_id BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  user_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (course_id, user_id)
);

CREATE TABLE chapters (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id  BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  summary    TEXT NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  is_preview BOOLEAN NOT NULL DEFAULT false,  -- free on the course's sales page
  blocks     JSONB NOT NULL DEFAULT '[]',     -- [{id, type, v, data}] — services/blocks.js
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX chapters_course ON chapters(course_id, position);

-- ── Access ────────────────────────────────────────────────────────────────
-- The only thing lesson pages check. Purchases, bundles, manual grants for
-- existing book buyers and (later) subscriptions all just write rows here.
CREATE TABLE entitlements (
  id            BIGSERIAL PRIMARY KEY,
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id     BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  source        TEXT NOT NULL CHECK (source IN ('purchase', 'manual', 'code')),
  order_item_id BIGINT,                       -- FK added in 002
  granted_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  note          TEXT NOT NULL DEFAULT '',
  expires_at    TIMESTAMPTZ,                  -- null = forever; set by subscriptions later
  revoked_at    TIMESTAMPTZ,
  revoked_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX entitlements_active ON entitlements(user_id, course_id) WHERE revoked_at IS NULL;
CREATE INDEX entitlements_course ON entitlements(course_id, created_at DESC);

-- A grant to an email with no verified account yet. Claimed (turned into an
-- entitlement) when that inbox is proven: via the claim link, or by
-- verifying an account registered with that email.
CREATE TABLE pending_grants (
  id         BIGSERIAL PRIMARY KEY,
  email      TEXT NOT NULL CHECK (email = lower(email)),
  course_id  BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  claimed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX pending_grants_open ON pending_grants(email, course_id) WHERE claimed_at IS NULL AND revoked_at IS NULL;

CREATE TABLE progress (
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id    BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  block_id     UUID NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, block_id)
);
CREATE INDEX progress_course ON progress(user_id, course_id);

-- ── Site content ──────────────────────────────────────────────────────────
-- About / Help / legal pages and News posts, same rich text as lessons.
CREATE TABLE pages (
  id           BIGSERIAL PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('page', 'news')),
  slug         TEXT NOT NULL CHECK (slug ~ '^[a-z0-9-]+$'),
  title        TEXT NOT NULL,
  excerpt      TEXT NOT NULL DEFAULT '',
  body         JSONB,
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at TIMESTAMPTZ,
  created_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, slug)
);

-- Required pages exist from day one as drafts so the footer links have
-- somewhere to go; Stripe wants terms/privacy/refunds before going live.
INSERT INTO pages (kind, slug, title) VALUES
  ('page', 'about', 'About'),
  ('page', 'help', 'Help & FAQ'),
  ('page', 'terms', 'Terms of Use'),
  ('page', 'privacy', 'Privacy Policy'),
  ('page', 'refunds', 'Refund Policy');

-- ── Operations ────────────────────────────────────────────────────────────
CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,                  -- 'grant.create', 'grant.revoke', 'course.publish', …
  target_type TEXT,
  target_id   TEXT,
  detail      JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_target ON audit_log(target_type, target_id, created_at DESC);

CREATE TABLE job_runs (
  name       TEXT PRIMARY KEY,
  last_ok_at TIMESTAMPTZ,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
