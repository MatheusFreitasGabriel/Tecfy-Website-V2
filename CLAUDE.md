# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Marketing website for Tecfy (a Brazilian software house). Single-language pt-BR site whose
primary job is lead generation: visitors browse plans, submit a contact form (protected by
Cloudflare Turnstile anti-bot verification), and land on a thank-you page where they can schedule
a meeting. Leads are written to Firebase Firestore via a Next.js Route Handler at `/api/leads`;
no external API is used.

## Commands

- **Dev server**: `npm run dev` → http://localhost:3000
- **Production build**: `npm run build` (not `npm build`)
- **Run production build**: `npm start`
- **Lint**: `npm run lint` / auto-fix: `npm run lint:fix`

There is no unit-test framework. **Stress/integrity tests**: `npm run stress` runs `scripts/stress/run.mts`
against a local **Firestore emulator** (project `demo-tecfy`; never production — the script aborts without
`FIRESTORE_EMULATOR_HOST`). Needs the global `firebase` CLI and **Java 21+** (`JAVA_HOME`). It calls the real
`crm/*` functions under heavy concurrency and checks invariants (no lost/duplicated/mixed data). Run it after
touching any transaction in `src/lib/admin/crm/`.

## Tech Stack

- **Next.js 16** (App Router) + **React 19**, **TypeScript 5**
- **Tailwind CSS 4** (via `@tailwindcss/postcss`), configured entirely in CSS — see theming below
- Default Next 16 bundler (Turbopack); `next.config.ts` is empty
- ESLint 9 + `eslint-config-next` 16 (flat config). ESLint 10 is **not** compatible with the
  bundled `eslint-plugin-react` — don't bump it.
- `package.json` `overrides` pins `jwks-rsa`'s `jose` to **5.x**: `jwks-rsa` (used by `firebase-admin/auth`)
  does `require('jose')` and jose 6 is ESM-only; on Vercel's runtime that threw `ERR_REQUIRE_ESM` and the
  admin login returned 500. Don't remove it unless `jwks-rsa` ships ESM. Check with
  `node --no-experimental-require-module -e "require('jwks-rsa')"`. `engines.node` is `22.x`.
- Fonts: local **InstrumentSans** loaded via `@font-face` in `src/styles/globals.css` (this repo
  does *not* use `next/font`; the README's mention of Geist is stale boilerplate)
- `swiper` (carousels), `react-icons` (plan/feature icons), `@calcom/embed-react` (scheduling)
- Analytics: Vercel Analytics + Speed Insights, Google Analytics/GTM and the Adopt.io cookie
  banner — all in `(public)/layout.tsx` (public site only, never in the admin)

## Architecture

### Routing
Two route groups (group names don't appear in the URL):
- `(public)` — `/` (home), `/contato`, `/thanks`, `/politicas/*` (privacidade, termos, cookies).
- `(admin)` — hidden admin panel, see "Admin panel" below.

`src/app/not-found.tsx` is the global 404 (rendered without the public chrome).

### Layout composition
- `src/app/layout.tsx` (root) only owns `<html>/<body>`, `globals.css`, global SEO metadata
  (Open Graph, Twitter, canonical) and the JSON-LD. **No visual chrome here.**
- `src/app/(public)/layout.tsx` wraps every public page with `<CursorBlob/>`, `<Header/>`,
  `<main>{children}<Faq/><Cta/></main>`, `<Footer/>`, plus GA/Adopt scripts and Vercel
  Analytics/SpeedInsights. FAQ and CTA therefore appear at the bottom of **every** public page —
  individual pages must not add their own, and must not render their own `<main>`.
- `Header` returns `null` on `/politicas/*` (that section has its own sidebar layout).

### Admin panel (hidden route)
- Pages live in `src/app/(admin)/internal-admin/` but are **never** served at `/internal-admin`.
  The public URL is `/${ADMIN_PATH}` (env var, server-only). `src/proxy.ts` rewrites
  `/${ADMIN_PATH}/*` → `/internal-admin/*` (adding `X-Robots-Tag: noindex`), returns 404 for direct
  `/internal-admin*` hits, and disables the panel entirely when `ADMIN_PATH` is unset.
- **Never commit the real slug** (not in code, docs, robots.txt or sitemap) and never expose it via
  `NEXT_PUBLIC_*`. Server components read it with `getAdminBasePath()` (`src/lib/adminPath.ts`)
  and pass it down as a `basePath` prop (links = `${basePath}/...`).
- Structure: `login/` (public login screen), `(app)/` (protected system — its `layout.tsx` calls
  `getAdminSession()` and redirects to `/login`), `api/session/*` (login API, reachable **only** at
  `/${ADMIN_PATH}/api/session...` — the root `/api` is not used for admin).
- `proxy.ts` also adds security headers to every admin response (CSP with per-request nonce,
  `X-Frame-Options: DENY`, `no-store`, HSTS, noindex) and redirects pages without the session
  cookie to `/login` (optimistic; real check is server-side).

### Admin authentication (security-critical — read before touching)
- **All Firebase Auth calls are server-side** via the Identity Toolkit REST API
  (`src/lib/admin/identityToolkit.ts`, key `FIREBASE_WEB_API_KEY`, never `NEXT_PUBLIC`). There is no
  Firebase client SDK. Flow: `POST api/session` (email + password + Turnstile action `admin_login`)
  → `{step:"mfa"}` or `{step:"enroll", qr, secret}` (first login enrolls TOTP) → `POST api/session/mfa`
  or `api/session/enroll` (6-digit code) → session cookie. `DELETE api/session` = logout (revokes
  refresh tokens).
- **2FA TOTP is mandatory**: `establishSession()` (`src/lib/admin/session.ts`) only mints the cookie if
  the ID token has `admin === true` and `firebase.sign_in_second_factor === "totp"`.
- Session = Firebase session cookie, 14 days (Firebase max), `HttpOnly; SameSite=Strict; Secure`,
  `__Host-` prefix in prod (`src/lib/admin/cookieNames.ts`). `getAdminSession()` verifies on every
  request: cookie signature/expiry locally (`verifySessionCookie(value, false)`), then — **in parallel** —
  `getUser` (does exactly what `checkRevoked` does: disabled account / `tokensValidAfterTime` vs `auth_time`,
  plus the *current* `admin` claim) and the `admin_sessions/{sid}` read. The same `getUser` supplies the fresh
  name/photo, so `getAdminProfile()` makes no extra network call. Don't reintroduce sequential calls here:
  each one costs 250–700 ms and runs on every page and API request.
- State between password and code lives in an AES-256-GCM encrypted HttpOnly cookie
  (`pendingCookie.ts`, key `ADMIN_PENDING_SECRET`), 5 min, max 5 attempts.
- Rate limit/lockout in Firestore `admin_rate_limits` (`rateLimit.ts`): IP 10 failures/15 min → 1 h
  lock + burst cap 30 req/10 min; email 5 failures/15 min → 30 min lock. Fails **closed**.
- Audit in Firestore `admin_login_logs` (`audit.ts`): every success/failure/lockout/logout with IP
  (`x-real-ip`/`x-forwarded-for`, never `cf-connecting-ip`) and Vercel geo headers. A successful
  login is undone if its audit write fails.
- Always return generic errors (`invalid_credentials`), never reveal whether the email exists.
- **Check order matters** (cost/DoS): gate/origin/JSON → input validation → Turnstile (or the
  encrypted pending cookie) → Firestore rate limit → Firebase Auth. Never touch Firestore before
  Turnstile. Lock keys: `ip_`, `emailip_` (5/15 min) and global `email_` (30/1 h) — see `rateLimit.ts`.
- **Proxy gate**: `proxy.ts` injects `x-admin-gate` (HMAC of `ADMIN_PENDING_SECRET`, `gate.ts`) and
  strips client copies; the admin layout and every admin route handler require it (404 otherwise).
  Any new admin route handler must go through `readGuardedJson`/`guardAdminRequest`.
- **Device-bound sessions**: besides the Firebase cookie there's a `sid` cookie →
  `admin_sessions/{sid}` with the UA hash. UA mismatch ⇒ refresh tokens revoked + `session_anomaly`.
  (A browser update changes the UA and forces a new login — expected.)
- **2FA enrollment window**: a QR code is only offered if the user has the `mfa_enroll_until` claim
  (set by `grant` / `allow-enroll` / `reset-2fa`, 30 min); it's removed right after enrollment.
- Pending cookie is bound to IP+UA (`attemptContextHash`) and carries a `jti`.
- Optional real-time alerts via `ADMIN_ALERT_WEBHOOK_URL` (Discord/Slack), sent with `after()`.
- Site-wide security headers live in `next.config.ts`; the admin additionally gets the nonce CSP.
- Access management: `scripts/admin-setup.mjs` (`enable-totp`, `grant`, `allow-enroll`, `revoke`,
  `reset-2fa`, `status`), run with `node --env-file=.env.local`.
- Local prod-mode testing (`npm start` on localhost) needs ADMIN_ALLOW_LOCALHOST=1 (origin + Turnstile hostname); never set it on Vercel.
- Turnstile verification is shared: `verifyTurnstile(token, ip, action)` in `src/lib/turnstile.ts`
  (also used by `/api/leads`). `TurnstileWidget` takes an `action` prop.

### The lead-capture flow (the core feature — spans several files)
1. **Plan selection** — `components/public/home/plans/PlansCards.tsx`: each "Assinar {plan}" button
   calls `router.push('/contato?plan=<planName>')`.
2. **Contact page** — `(public)/contato/page.tsx`: reads the `?plan` query param via
   `useSearchParams` and passes it to `<Form selectedPlan={...}/>`.
3. **Form submit** — `components/public/contato/Form.tsx`: validates client-side, then calls
   `insertLead()` (`services/leads/insertLead.ts`), which POSTs a `LeadRequest`
   (`{ lead_name, lead_email, lead_phone, interest_plan, turnstile_token, utm? }`) to `/api/leads`.
   `utm` = the campaign link's `utm_*` params, captured by `<UtmCapture/>` (public layout) into
   `localStorage` (`src/lib/site/utm.ts`, 30 days, last touch) — see "Marketing → Campanhas".
4. **Success** — the form writes `{ lead_name, lead_email }` to `sessionStorage` under the key in
   `src/lib/contactThanksSession.ts` (`tecfy_contact_thanks`), then `router.push('/thanks')`.
5. **Thank-you page** — `(public)/thanks/page.tsx` is **gated by that sessionStorage key**: if the
   key is missing it redirects to `/contato`. When present, it prefills the Cal.com embed
   (`tecfydev/briefing-sem-modestia`, namespace `30min`) with the lead's name/email.

Cal.com scheduling lives **only on `/thanks`**, not on the contact form.

Error handling: `insertLead` throws `LeadInsertError` carrying the HTTP status. `Form.tsx` maps
status → `ApiFeedbackModal` type: **409 → conflict**, **429 → rate_limit**, otherwise **error**.

### Service layer & lead capture
`src/services/leads/insertLead.ts` POSTs lead data (including a Cloudflare Turnstile token) to
the local `/api/leads` endpoint. Request/response types live in `src/services/types.ts`. The
Route Handler (`src/app/api/leads/route.ts`) validates input, verifies the Turnstile token
against Cloudflare, and writes to Firestore via `getAdminDb()` from `src/lib/firebaseAdmin.ts`
(lazy init — call it inside the request handler, never at module top level, or `next build`
breaks when Firebase env vars are absent).
Turnstile is verified server-side; the token is single-use and must be reset after each submit
attempt. Each submission creates a **contact** (`contacts`) plus a **lead** (`leads`, `schema_version: 2`,
`entry: "website"`) linked to it. A known e-mail is **not** rejected anymore: the return is logged as a
system note on that contact's latest lead + a `lead_returned` notification/e-mail (the API no longer returns 409;
the 409 branch in `Form.tsx` is now unused).

### Admin CRM (Firestore)
- Model in `src/lib/admin/crm/types.ts`: `leads` (an opportunity; `entry` = `manual`|`website`, set
  server-side only), `contacts`, `companies`, `contracts`, `products`. Select options (stage, source…)
  live in `src/lib/admin/crm/options.ts`; shared client/server validation in `crm/validation.ts`.
- Manual lead creation: `CreateLeadModal` → `POST ${basePath}/api/crm/leads` (gate + session) →
  `createManualLead()` writes company → contact → lead in one transaction.
- **Request budget (keep it low)**: reads go through `crm/cache.ts` (`unstable_cache`, tags `crm-*`); every
  write route calls `invalidateCrm(...)` with `revalidateTag(tag, { expire: 0 })`. The leads list is cached in
  pages of 1,500 (cursor = created_at nanos + doc id; Next's cache rejects items > 2 MB), limit 5,000.
  `LeadsView` never `router.refresh()`es after an action: routes return what changed and the view keeps a local
  layer (`patches`/`added`/`removed`) over the server list, reset when a new list arrives ("Atualizar lista").
  Contact/company pickers load on demand (`GET …/api/crm/options`, `crmOptionsStore`); the drawer loads
  notes + e-mails in one `GET …/api/crm/leads/[id]/activity`, kept per lead in memory. The bell polls
  `?since=` only while the tab is visible.
- **Transactions: point reads only, never queries** (queries lock index ranges and deadlock under load — proven
  by the stress test). Contact e-mail uniqueness = `contact_emails/{sha256}` → `{ contact_id, latest_lead_id }`
  (`crm/contactIndex.ts`); `ensureEmailIndex` repairs legacy contacts *before* the transaction. Website
  submissions: `crm/websiteLead.ts` (`registerWebsiteLead`). Manual create is idempotent (`request_id` → lead id
  `m_<uuid>`). Notes are plain creates (no transaction, no write to the lead doc). Bulk ops are transactions that
  skip vanished leads. `crm-setup.mjs backfill-email-index [--apply]` indexes pre-existing contacts.
- Leads list (`LeadsView`): search/filters/sort/pagination run client-side over the loaded leads.
  Row and bulk actions go to `POST ${basePath}/api/crm/leads/bulk` (`set_qualification|set_stage|
  set_status|set_owner|convert|delete`, ≤200 ids). `convert` creates a minimal `deals/{id}` and marks the lead
  (`deal_id`, `converted_at`); `delete` removes only the lead, never its contact/company.
- Lead details are read-only by design (no editing of saved data). Notes are an append-only timeline in
  `leads/{id}/notes` (author + server time), via `GET/POST …/api/crm/leads/[id]/notes` (`crm/notes.ts`).
- New website lead → `/api/leads` writes an `admin_notifications` doc in the same transaction (bell in the
  sidebar, `NotificationBell`, polls `GET …/api/notifications?since=` every 60 s while visible; per-user `read_by`) and, via
  `after()`, `notifyNewWebsiteLead()` e-mails `LEAD_NOTIFY_EMAIL` (default contato@tecfy.dev) with the
  phone + WhatsApp link, plus the optional Discord/Slack webhook. The panel URL is never put in e-mails.
- Owner assignment = bulk action `set_owner` (also in the details drawer); linking a contact/company to a lead
  that has none = `POST …/api/crm/leads/[id]/links` (never replaces an existing link). Both write a
  `kind: "system"` note to the lead timeline.
- **Contacts & companies** (`crm/contacts.ts`, `crm/companies.ts`): lists at `/contatos`, `/empresas`; detail is a
  full page (`/contatos/[id]`, `/empresas/[id]`), not a modal. Unlike leads they ARE editable, but every edit
  writes a `system` note with the diff (`crm/diff.ts`); nothing is deleted — `status: ativo|inativo` instead
  (missing = ativo). Unique e-mail per contact (`contact_emails`) and unique CNPJ per company
  (`company_cnpjs`, `crm/companyIndex.ts`) — also enforced in "Criar lead"/"Vincular" (reuses the existing one).
  A company is **Cliente** when it has an active `contracts` doc with its `company_id`, otherwise "Prospect". Timelines for all three use `crm/notes.ts`
  (`listNotes`/`addNote` by parent collection) and the shared `components/admin/shared/NotesTimeline`.
- **Negociações** (`crm/deals.ts`, `crm/dealValidation.ts`, UI in `components/admin/deals/`): **board → pipelines →
  stages (max 6)**. `boards`, `pipelines` (`stages: [{id,name,color,probability}]`, `custom_fields`), `deals`
  (`pipeline_id`, `stage_id`, fractional `position`, `status` em_andamento|pausada|perdida|vendida, `qualification`
  1–5 stars, `version`), append-only `deals/{id}/history`, `tasks` (`done`, `due_at`). Default board `comercial` +
  pipeline `vendas` are auto-created (fixed ids) on first read. Legacy deals (no pipeline/stage) are placed in the
  default pipeline's first stage **at read time** (`placeDeals`), never migrated. Ids: manual `d_<request uuid>`
  (idempotent), converted lead `l_<leadId>` (one deal per lead — the Leads bulk "convert" uses the same id). Kanban drag
  = `POST …/api/crm/deals/move` writes ONE doc (stage + position between neighbours); the move tx re-reads the pipeline,
  so a removed stage rejects with 409 `pipeline_changed`. Removing a stage with deals requires `stage_moves`.
  Boards/pipelines are archived, never deleted. Funnel + view live in the URL (`?funil=&visao=lista`);
  `?converter=<leadId>` opens the convert modal (Leads drawer links here). Cache tags `crm-deals`, `crm-pipelines`,
  `crm-tasks`; the list ships open-task due dates and the client computes today/overdue (`useNow`).
- **Deal page** (`/negociacoes/[id]`, `crm/dealDetail.ts`, UI in `components/admin/deal-detail/`): edits go through
  `PATCH …/api/crm/deals/[id]` with `version` (optimistic concurrency → 409 `stale`), one history entry per changed
  field; linking contact/company only fills an empty link. **Won** = `POST …/won` (product read from `products`,
  never written; `kind` recorrente|unico must match the product's billing) creates `contracts/deal_<id>` (idempotent;
  needs `company_id`; `billing`, `monthly_value`/`setup_value`/`one_time_value` in reais); **reopen** a won deal deletes
  that contract unless it is already cancelled (real billing history stays). Files: Firebase Storage (`FIREBASE_STORAGE_BUCKET`,
  private bucket) via 5-min signed PUT (`x-goog-content-length-range`) → `POST …/files/[fileId]` re-checks size, magic
  bytes (PDF / OOXML zip) and SHA-256 (dedupe per deal) on the server; downloads are 5-min signed URLs, logged in
  history. Bucket CORS: `scripts/storage-setup.mjs`. Queries here use equality filters only (no composite indexes).
- **Tasks** (`crm/tasks.ts`, `/tarefas`, UI in `components/admin/tasks/`): a task links to a deal, lead, contact,
  company, campaign or nothing (`parent_type/parent_id/parent_label`; legacy tasks only have `deal_id`). Every action is
  logged on the parent (deal → `history`; lead/contact/company/campaign → system note), reading the parent inside the
  transaction so nothing is written under a deleted parent. Recurrence: completing creates the next occurrence in
  the SAME transaction and stores `next_task_id` (double complete never duplicates); `nextOccurrence` keeps the
  Brasília time and jumps over long overdue periods. Screen data = `getCachedTasks()` (open tasks paged by doc id +
  done in the last 60 days, tag `crm-tasks`); bulk ops ≤100 (`POST …/api/crm/tasks/bulk`). The bell gets a per-user
  summary (overdue/today/reminders) from that cache and fires reminders client-side (toast + browser Notification).
- **Importar lista** (`/leads/importar`, `crm/leadImport/*`, UI in `components/admin/leads/import/`): the .xlsx/.csv is
  read in the BROWSER (`sheet.ts`, no library: zip via `DecompressionStream`); columns/conversion/validation are pure
  (`columns.ts`, reuses `validate*Form`) and the row status/action logic too (`review.ts`: erro, sem_contato — no
  e-mail/phone/site, user rule —, duplicado = open lead of same contact/company/e-mail/phone, repetido in file,
  existente, novo). `POST …/api/crm/leads/import/analyze` is read-only (cached lists passed into `analyzeImportRows` +
  `getAll` of matched docs for the "planilha × CRM" diff). `POST …/import/commit` (≤25 rows) → `createManualLead`
  (lead id from import_id+line → idempotent, `import_id` on the lead), "update" = fixed-id system note on the existing
  lead, "fill" = only EMPTY contact/company fields via `updateContact`/`updateCompany` (never overwrites). History in
  `lead_imports` (tag `crm-imports`). Matching companies by site uses `CompanyRow.website`.
- **Produtos** (`/produtos`, `/produtos/[id]`, `crm/products.ts`, `crm/productValidation.ts`, UI in
  `components/admin/products/`): catalog with KPI cards + one card per product (stats from `listContracts`).
  `billing` = mensal | sob_consulta | unico (docs without it: mensal if `monthly_price`, else sob_consulta — `toProduct`),
  plus `one_time_price`, `setup_fee`, `min_term_months`, `features`, `color` (stage palette → `--admin-stage-*`), `icon`,
  `highlight`, `active`, `sort`. Changes go to `products/{id}/history`. Never deleted once sold (only deactivated);
  delete allowed only with zero contracts. **Revenue** (`revenue.ts` `computeStats`): active contracts and monthly =
  recurring only; annual = monthly × months billed + setup/one-time signed in the current year. **Cancel contract** =
  `POST …/api/crm/contracts/[id]/cancel` (date + `cancelReasons`), logged on the deal and the product; cancelling
  inside the fidelity term is allowed with a warning. Cache: `getCachedProducts`/`getCachedProductDetail`, tags
  `crm-products`, `crm-contracts` (won/reopen/cancel invalidate it).
- Message templates: built-ins in code (`BUILTIN_TEMPLATES`, read-only) + custom ones in
  `message_templates` (`POST …/api/crm/templates`).
- `scripts/crm-setup.mjs migrate-leads [--apply]` converts pre-v2 website leads (dry-run by default).
- **Site publishing** (`crm/siteCatalog.ts`, `POST …/api/crm/site` publish|restore): products are the DRAFT; "Publicar no site" writes
  `site_content/plans` + a copy in `site_publications` (restore = old snapshot with current promos). Product fields `site_visible`,
  `site_section` (monthly|oneTime), `site_price_label`, `site_cta`, `feature_icons` (parallel to `features`), `monthly_goal`. Draft ×
  published diff = `diffSitePlans` (ignores promo/price_change). Cache tag `crm-site`; `invalidateSite()` also hits `site-plans` + `/`.
- **Promotions** (`crm/promotions.ts`, `…/products/[id]/promotions[/promoId]`): one at a time, denormalized on `products/{id}.promo`
  (ISO dates, status derived), history in `products/{id}/promotions`. **Scheduled price change** = `products/{id}.price_change`
  (`PATCH …/products/[id] {price_change}`), applied lazily by `applyDuePriceChanges` on catalog reads. Both go live immediately by
  patching the snapshot (`siteSnapshot.ts` `patchPublishedPlan`, point reads in the tx). Won contracts store `promotion_id`/`list_price`.
  Product page "Visão geral" = pure `crm/productAnalytics.ts` (contracts + website leads where `interest_plan` == product name).
- Don't seed or edit `products` data from scripts — the user manages the catalog through the Produtos screen.

### Marketing → Campanhas (`/marketing/campanhas`)
- Server: `crm/campaigns.ts` (writes), `crm/campaignViews.ts` (screen data), pure `crm/campaignValidation.ts` (form, slug, status
  from dates, `trackingUrl`, expense/link/UTM parsing) and `crm/campaignMetrics.ts`; UI in `components/admin/campaigns/`; routes
  `…/api/crm/campaigns` (POST create, idempotent `c_<uuid>`), `…/campaigns/[id]` (PATCH `campaign|status|expense|remove_expense|link|
  remove_link|checklist`, DELETE only with zero leads), `…/[id]/notes`. Cache tag `crm-campaigns` (`getCachedCampaigns`).
- `campaigns/{id}` holds the form + `expenses[]` (≤300) + `links[]` (≤40) in ONE doc (list needs spend without N reads); timeline
  in `campaigns/{id}/notes` (system note with the diff on every change). `manual_status` = planejamento|pausada|cancelada|null; null
  → status from dates (agendada/ativa/encerrada). New campaigns start in Planejamento. Archive instead of delete.
- **Tracking link**: `slug` = `utm_campaign`, unique via `campaign_slugs/{slug}` → `{ campaign_id }`, never freed on rename (old
  links keep working; `slug_aliases`). Public `<UtmCapture/>` stores `utm_*`; `/api/leads` sends `parseUtm(utm)` to
  `registerWebsiteLead`, which resolves the slug with point reads in its transaction (`readCampaignBySlug`) and writes
  `campaign_id`, `campaign` (name), `utm` and `source` from the channel (`CHANNEL_LEAD_SOURCE`).
- Leads: `LeadForm.campaign_id` (selector in "Criar lead", options `GET …/api/crm/options?type=campaigns`); `LeadForm.campaign`
  text (planilha/IA) is matched by slug/name in `createManualLead` (`findCampaignIdByText`), else kept as legacy free text.
  `LeadRow.campaign` without `campaign_id` = old free-text value.
- Metrics are computed from the existing caches (leads, deals, contracts — `ContractLite` carries `lead_id`/`deal_id`): a sale counts
  for the campaign of the lead (contract.lead_id or deal.lead_id). "Valor contratado" = setup + one-time + monthly × fidelity;
  ROI = (contracted − spent) / spent; CPL/CAC use the expenses.
- Planning tasks are ordinary `tasks` with `parent_type: "campaign"` (shown in Tarefas too); "checklist padrão" creates 7 in one
  transaction, once (`checklist_applied_at`).
- The campaign page also lists the Operacional posts linked to it (`CampaignDetail.posts`, from `getCachedMarketing`).

### Marketing → Operacional + Dashboard (`/marketing/operacional`, `/marketing`)
- Code in `src/lib/admin/marketing/`: `types.ts`, pure `marketingValidation.ts` (forms, pt-BR number parsing "1,2 mil"/"3,4k", m:ss,
  14-day `analysisState`) and `marketingMetrics.ts` (weeks, followers gained/lost, dashboard); server `channels.ts` (+ followers) and
  `posts.ts`. UI in `components/admin/marketing/` (own SVG charts in `marketingCharts.tsx`). Routes `…/api/crm/marketing/{channels,
  channels/[id],followers,posts,posts/[id],posts/[id]/notes}`. Everything is typed in by hand (no social-network APIs).
- `marketing_channels` (a "folder": network, pessoal|empresa, handle, color, `follower_goal`, ≤8 `extra_metrics` defs) — archived, deleted
  only with zero posts. `marketing_posts` (status ideia→roteiro→pronto→agendado→publicado|descartado, content type, pillar, hook/script/
  caption/cta/hashtags, `campaign_id`, `metrics{}` fixed keys `POST_METRICS`, `extra_metrics{defId}`, `insights`, `metrics_collected_at`);
  system note with the diff on every change (`marketing_posts/{id}/notes`). Published posts are never deleted. `marketing_followers`
  doc id `<channel>_<AAAA-MM-DD>` (same day replaces): total + optional gained/lost; missing ones come from the difference of totals.
- Cache `getCachedMarketing()` (tag `crm-marketing`) = channels + posts WITHOUT the long texts (`select`) + followers; the post page
  reads the full doc directly (`getPost`).
- **14-day alert** = task `tasks/pa_<postId>` (`parent_type: "post"`), created/re-dated/removed by `syncAnalysisTask` in the same
  transaction as the post write (published + no metrics); `savePostMetrics` completes it the first time. Post page URL:
  `/marketing/operacional/posts/[id]` (no channel in the path). Sidebar active item = longest matching href.
- **Tarefas do marketing** (`/marketing/tarefas`, `MarketingTasksView`): pure `marketingSchedule.ts` (slots, compliance, on-time, overdue, streak,
  heatmap, `planWeekDrafts`, built-in holidays). `marketing_channels.schedule` = `{ weekdays[7] (Mon→Sun, 0–5), mix{type: n/week} }` (null = no
  goal; the CURRENT goal applies to all history). The calendar IS the posts (`planned_date`; published → `published_at`), no extra collection;
  drag = `PATCH posts/[id] {planned_date}` (not for published), "Marcar postado" = `{publish:{date,time,url}}` → `publishPost` (creates the
  14-day task). "Planejar semana" = `POST …/marketing/plan-week {week, preview?}` → "ideia" drafts with fixed ids `p_auto_<channel>_<day>_<n>`
  (idempotent, ≤60). Custom special dates in `marketing_dates` (`…/marketing/dates` POST/DELETE, part of `getCachedMarketing`); holidays are code.

### AI assistant (`/assistente`)
- Chat with Claude inside the admin (`src/lib/admin/ai/`, UI in `components/admin/assistant/`, routes `…/api/ai/*`). Server-only
  `ANTHROPIC_API_KEY`; `@anthropic-ai/sdk` Messages API, **manual tool loop** with streaming (`loop.ts`), NDJSON to the browser
  (`chatTypes.ts` `StreamEvent`). The client sends only the new message; history lives in Firestore.
- 3 strengths (`models.ts`): fraco = `claude-haiku-5-5`, medio = `claude-sonnet-5-5` (default), forte = `claude-opus-5-5`, plus the
  US$ price table used for cost. Medio/forte send server-side `fallbacks: "default"`.
- Storage per user, no composite indexes: `ai_users/{uid}` (`settings`), `…/conversations/{id}` + `messages/{seq}` (exact API content
  as JSON), `…/usage/{AAAA-MM-DD}`, `w_{monday}`, `m_{AAAA-MM}` (cost + calls per strength), `…/memories`, `…/actions`;
  `ai_usage_global/{day}`.
- **History is append-only and the system prompt is frozen at conversation creation** (`systemPrompt.ts`, memories included); date/time
  goes in a `<contexto>` block at the start of each user message. Editing old messages, the system or the tool set mid-conversation
  breaks prompt caching and preserved thinking (requests also send `prefix_mismatch_behavior: "drop_block"`). Tool order in
  `tools/registry.ts` is fixed for the same reason. The only allowed rewrite is **cutting the tail**: edit/regenerate send
  `replace_from` (seq of a user message) → `truncateConversation` deletes it and everything after (the prefix stays identical).
- **Spend limits (R$)** per user: day `AI_DAILY_LIMIT_BRL` (default 5), week `AI_WEEKLY_LIMIT_BRL` (default 7×), month
  `AI_MONTHLY_LIMIT_BRL` (default 30×); users can only lower them (Configurações). Optional `AI_GLOBAL_DAILY_LIMIT_BRL`; `AI_USD_BRL`
  (default 6). Every API call's cost is added immediately (`recordUsage`) and checked before each call; `max_tokens` is capped to the
  smallest remaining budget. Usage icon in the composer (`UsagePopover`) shows day/week/month + per-strength. Rate limit
  `hitKey(aiUserKey(uid))` 30 msgs/10 min.
- Read tools: `tools/read.ts` (over the `getCached*` caches + `dashboardMetrics`). Write tools (`tools/write.ts` + `tools/update.ts`:
  create/update leads, convert, notes, tasks, deals, contacts, companies, link, templates, e-mail, memory suggestion) NEVER write: they
  validate with the screens' validators and create a pending proposal `ai_users/{uid}/actions/{id}` (30 min TTL, ≤25 items) shown as
  `ActionCard`. Only `POST …/api/ai/actions/[id]` (`decideAction`, user click) executes, as the user, through the existing `crm/*`
  functions; `pending→executing` is a transaction. The outcome reaches the model in `<resultado_das_propostas>` on the next user message
  (`takeActionReports`). `preparar_whatsapp` is display-only (`ready`, wa.me link). Never allowed: delete, won/lost, contracts,
  products, pipelines. Tool results are untrusted data (lead text comes from the public form).
- Memories (`memories.ts`, ≤50 × 300 chars) and settings live at `/assistente/configuracoes`; the AI can only *suggest* a memory.
- Answers render with `assistant/Markdown.tsx` (React elements, no HTML; only internal `/…` links are clickable; tables get Copiar/
  Baixar CSV). "Perguntar à IA" (lead drawer, deal page) opens `/assistente?pergunta=…` prefilled, never auto-sent.

### Theming (Tailwind v4, CSS-first)
There is **no `tailwind.config.js`**. All design tokens are CSS variables defined in
`src/styles/globals.css`: raw values in `:root`, then re-exported to Tailwind via the `@theme`
block as `--color-*` / `--font-*`. This generates custom utility classes used throughout the app —
e.g. `bg-background-secondary`, `text-text-primary`, `text-secondary`, `border-border-primary`.
When adding UI, use these token classes instead of hardcoded hex/Tailwind palette colors. The site
is a fixed dark theme (black background); there is no light-mode toggle.

### Pricing display
The landing plans come from the admin **Produtos** screen. `Plans.tsx` (server) → `getSitePlans()` (`src/lib/site/getSitePlans.ts`,
`unstable_cache` tag `site-plans`) reads the published snapshot `site_content/plans` (`SitePlan[]`); if never published or Firestore
fails, it falls back to the static `plans/PlansCardsData.ts` (`fallbackPlans`). `PlanCard.tsx` is the single card component (landing +
admin previews). Promo / scheduled-price state is time-based and computed at render (`priceAt` in the pure `src/lib/site/plans.ts`),
re-checked on the client with `useClock`. Home is ISR (`revalidate = 300`) + `revalidatePath("/")` on publish.
Only the plan **name** string is sent to the API as `interest_plan`.

### Data colocation
Static content lives in `*Data.ts` files next to the component that renders it — e.g.
`FaqData.ts`, `TestimonialsPersonsData.ts`, `PlansCardsData.ts`, `footerData.ts`. Edit content
there rather than inline in JSX.

## Conventions & gotchas

- **`src/shemas/` is misspelled** (should be "schemas") but the folder name and the import path
  `@/shemas/validationSchema` are consistent across the code — do not "fix" it without updating
  imports. It contains `validateEmail` / `validatePhone` / `validateOTP`.
- Phone input uses `maskPhoneNumber` from `src/utils/masks.ts` (Brazilian `(NN) NNNNN-NNNN` format).
- Path alias `@/*` maps to `src/*`.
- Components that use hooks (`useSearchParams`, `useRouter`, `useState`) are `"use client"`;
  section/data components are server components by default.
- UI text is in Portuguese (pt-BR); keep new user-facing copy in Portuguese.
- Home sections are spaced with the `gap-[64px] lg:gap-[128px]` pattern in `(public)/page.tsx` —
  follow it when adding a new section.
- Deployed on Vercel; environment variables are managed in the Vercel dashboard. The full list is
  in `.env.example` (copy to `.env.local` for local dev).
- Known lint errors (pre-existing, `react-hooks/set-state-in-effect`) in `Form.tsx`,
  `thanks/page.tsx` and `Header.tsx`.
