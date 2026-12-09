# myguitartips.org

Online guitar lessons that go with Evan & Jake's books. Students buy a book (printed or PDF) or the online lessons, and that unlocks the course: an intro, then short drills they can loop, slow down and tick off as they go. Teachers build each course in a block-based curriculum editor.

**Phase 1 (this repo now):** the public site, accounts, the curriculum builder, media uploads and encoding, products and prices, and the manual access tool for people who already own a book.
**Phase 2:** Stripe checkout (the brothers' account) for digital products.
**Phase 3:** physical books — fulfillment queue, Pirate Ship export, shipping rates.
Unbuilt features keep their schema and routes in place, return `501` with a reason, and are labelled `PHASE 2 SEAM` / `PHASE 3 SEAM` in the code.

## Stack

| | |
|---|---|
| `frontend/` | Vue 3 + vite + pinia, served by nginx. Public site, student player and `/admin` in one build. TipTap (admin-only chunk) for rich text. |
| `backend/` | Node 20 + Express (ESM) + `pg`. `src/server.js` is the API; `src/worker.js` (same code, ffmpeg image) encodes media. |
| Postgres 16 | Beachhead stateful service. Numbered migrations in `backend/src/db/migrations/`, applied on boot. |
| Cloudflare R2 | All media: course videos, PDFs and images. Lives on the brothers' Cloudflare account. |
| Resend | Transactional email (verify, reset, invites, access granted). |
| brew-bucket | Nightly `pg_dump` only — not used for media. |

## How the pieces fit

**Access comes only from `entitlements`.** Every lesson page checks that table and nothing else. Manual grants already write to it; purchases (phase 2), bundles, redemption codes and subscriptions (later) will too. A product lists the courses it unlocks in `product_courses`, so a course, PDF, printed book or bundle all work the same way.

**Grants wait for a proven inbox.** A grant to an email with no verified account goes into `pending_grants`. It is claimed through the emailed claim link, by verifying that email, or by a password reset. Otherwise anyone could register with someone else's email and take their course.

**Curriculum.** Course → chapters → blocks (`learn`, `drill`, `video`, `image`, `bookref`, `tip`), stored as JSON on each chapter and checked by `services/blocks.js`.
- To add a block type: add it to `TYPES` there, add a form in `admin/BlockForm.vue` and a renderer in `components/BlockView.vue`. No migration needed.
- Publishing copies the course into `courses.published_snapshot`, and that copy is all students ever read. Drafts never leak, and block ids stay stable, so student progress survives edits.
- Rich text is stored as TipTap JSON, sanitized on save, and rendered with Vue render functions (never `v-html`).

**Media pipeline.**
1. The browser asks the API to start an upload, then uploads straight to R2 in 16 MB parts using presigned links.
2. `complete` queues a job in the Postgres `jobs` table and wakes the worker with `NOTIFY`.
3. The worker encodes H.264 MP4s at 720p and 1080p (never larger than the source; portrait video handled) with `+faststart`, plus a poster frame. Images get 1600px and 640px copies.
4. Players get presigned GETs that expire after 3 hours. The player refetches when one expires.

Deleting a file is a soft delete: R2 objects are purged after 30 days, and files used in a published course can't be deleted.

**Roles** (`users.roles`; roles can be combined, and superadmin passes every check):
- **superadmin:** everything.
- **admin:** all content, people, pages and orders.
- **teacher:** only courses they're listed on in `course_teachers`. That covers content, media, prices of products that unlock only their own courses, and access grants for those courses.

This model is an assumption; see `services/permissions.js` and confirm it with Evan & Jake.

## Deploying on Beachhead

App on the client-platform instance; public service `frontend:80`, health `/healthz`, `postgres` stateful. **Leave auto-pause off** (`backend` runs the backup scheduler and phase-2 webhooks; `worker` must be awake to encode).

Env vars (dashboard). Anything compose substitutes must be **global**; the full list is in `.env.example`:
- `DB_PASSWORD`, `PUBLIC_URL`
- `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PRIVATE_BUCKET`, `R2_PUBLIC_BUCKET`, `R2_PUBLIC_BASE_URL`
- `BREW_BUCKET_URL`, `BREW_BUCKET_KEY`

First visit to the site goes to `/setup`, and the account created there becomes superadmin. Invite Evan (admin) and Jake (teacher) from **Admin → People**.

### R2 setup (on the brothers' Cloudflare account)

1. Create two buckets: `mgt-private` and `mgt-public`.
2. On `mgt-public`, connect the custom domain `media.myguitartips.org`. Leave `mgt-private` with no public access.
3. Create an API token with Object Read & Write on both buckets. That gives `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`; the account id is on the R2 overview page.
4. Add a **CORS policy on both buckets**. Without it, uploads fail. ETag must be exposed:
   ```json
   [{ "AllowedOrigins": ["https://myguitartips.org"], "AllowedMethods": ["GET", "PUT", "HEAD"],
      "AllowedHeaders": ["*"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3600 }]
   ```
   Add `http://localhost:5173` while developing.
5. If the public domain changes, update `frontend/security-headers.conf` (CSP) as well.

## Local dev

```sh
# backend (Postgres on localhost, emails print to the log without RESEND_API_KEY)
cd backend && npm install && DB_PASSWORD=… node src/server.js
cd backend && node src/worker.js            # needs ffmpeg on PATH
# frontend
cd frontend && npm install && npm run dev   # http://localhost:5173, proxies /api to :3001
```

`backend/test/e2e.mjs` walks the whole phase-1 flow against a running API, worker and an S3 mock. The header comment explains how to run it.

## Deliberately not built yet

| | Where the seam is |
|---|---|
| Stripe checkout and webhooks (phase 2) | `routes/store.js`; `orders`/`order_items` in migration 002 |
| Fulfillment: ship + tracking email, packing slip, Pirate Ship CSV, rate editor, low-stock email (phase 3) | `routes/admin/orders.js` |
| International: VAT/GST via Stripe Tax, non-US zones, customs | Schema is ready (currency, country-keyed zones); data + Stripe Tax registrations |
| Outside creators / payouts | `teachers.stripe_account_id` (Connect) |
| Subscriptions | `entitlements.expires_at` |
| Redemption codes in books | `entitlements.source = 'code'` |
| Captions upload | `assets.captions_key` |
| Resuming an interrupted upload | Abandoned uploads are swept after 24h |
| Real logo | `components/Wordmark.vue` — drop in `public/logo.svg` (Eras outlined) |
| Prerendering public pages for SEO | — |
