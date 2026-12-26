# Architecture

How Musivault is put together: the parts, how a request travels, where data lives, what runs in the background,
and the rules the code follows. Read it to find your way around before changing something. For setting values see
[configuration](configuration.md) (every setting named below links to its entry there); for working on the code see the [developer guide](developer-guide.md).

> **Keeping this page true.** A change that adds a service, a model, a route group, a background task or a
> cross-cutting rule updates the matching section in the same pull request.

## The parts

```mermaid
flowchart TB
    browser["Browser<br/>React app, installable"]
    proxy["Reverse proxy<br/>TLS, optional, yours"]

    subgraph fe["Frontend container"]
        nginx["nginx<br/>serves the app<br/>proxies /api and /uploads"]
    end

    subgraph be["Backend container"]
        api["Express + Mongoose API"]
        sched["Background scheduler"]
        files[("uploads and logs volumes")]
        api ~~~ sched ~~~ files
    end

    subgraph dbc["Database container"]
        db[("MongoDB 7")]
    end

    subgraph ext["External services"]
        discogs["Discogs"]
        osm["MusicBrainz, OpenStreetMap"]
        shows["Ticketmaster, Spotify"]
        oidc["OIDC provider"]
        discogs ~~~ osm ~~~ shows ~~~ oidc
    end

    browser -->|HTTPS| proxy
    proxy --> nginx
    nginx -->|"/api, /uploads"| api
    api --> db
    db ~~~ discogs
    api -->|"HTTPS, outbound"| discogs
```

| Part | Technology | Role |
|---|---|---|
| `frontend/` | React 19, TypeScript, Vite, Tailwind + daisyUI, react-router, react-i18next, Recharts | The single-page app. In the Docker installation it is static files served by nginx |
| `backend/` | Node.js 24, Express, Mongoose, pino | The JSON API under `/api`, the cover files under `/uploads`, the scheduler |
| MongoDB 7 | Mongoose models | All data. Nothing else is stored, except uploaded covers on disk |
| Reverse proxy (yours) | Caddy, Traefik, nginx… | Optional TLS in front of the frontend container |

There is no queue server, cache server or search engine: caches are Mongo collections or in-process maps, and
text search is done in the browser or with Mongo queries.

## Request flow

1. The browser loads the app from nginx. Client-side routes (`/app/collection`, `/app/wantlist`…) fall back to
   `index.html`.
2. The app calls `/api/...` on the **same host**. nginx forwards it to the backend ([`BACKEND_HOST:BACKEND_PORT`](configuration.md#backend_host-and-backend_port))
   and passes `Host`, `X-Forwarded-For` and `X-Forwarded-Proto`. Long timeouts (1 hour) allow a big CSV import.
3. The backend's middleware, in order: CORS (same-origin is accepted, others only if listed in [`CORS_ORIGINS`](configuration.md#cors_origins)),
   JSON body parsing, cookie parsing, `helmet` security headers, the version header.
4. A route group handles it. Almost every route first passes `protectRoute`, which reads the `jwt` cookie, checks the
   signature and that the user's token version is still current, and puts the user on the request.
5. Controller → service → model, then the JSON answer.

```mermaid
sequenceDiagram
    participant B as Browser
    participant N as nginx (frontend)
    participant A as Express (backend)
    participant M as MongoDB
    B->>N: POST /api/collection (cookie jwt)
    N->>A: proxy, with Host and X-Forwarded-* headers
    A->>A: CORS, body and cookie parsing, helmet
    A->>A: protectRoute: verify jwt and token version
    A->>M: load the user
    A->>A: controller, then service
    A->>M: read or write
    A-->>N: JSON
    N-->>B: JSON
```

`/uploads` serves cover images of manually added albums from the `uploads` volume.

### Authentication

- **Local accounts:** email or username plus password (hashed). Login sets an HTTP-only `jwt` cookie, valid 15 days,
  `Secure` outside development (see [`NODE_ENV`](configuration.md#node_env)); the signing key is [`JWT_SECRET`](configuration.md#jwt_secret). Logging in and signing up are rate limited (100 attempts per 15 minutes per address, as seen through [`TRUST_PROXY`](configuration.md#trust_proxy)). Public signup can be closed with [`SIGNUP_ENABLED`](configuration.md#signup_enabled).
- **SSO:** OpenID Connect with PKCE, configured by the [`OIDC_*` variables](configuration.md#single-sign-on-oidc). The backend redirects to the provider, handles the callback, creates or finds
  the user and sets the same cookie, then sends the browser to [`FRONTEND_URL`](configuration.md#frontend_url).
- **Sessions are revoked** by bumping a per-user token version: changing a password signs out every other session.
- **Roles:** a user is an administrator or not. Admin routes and pages check the flag on the server.
- Security-relevant events (logins, throttling, user changes) are written as structured `audit` log lines.

## The backend

```
backend/src/
  server.ts         app wiring, middleware, route registration, startup order
  config/           environment-derived settings (cors, auth, oidc, logger, version, database)
  routes/           one file per route group: URL → controller, plus the middleware it needs
  controllers/      read the request, call services, shape the response. No business rules
  services/         the business logic and everything that talks to the outside
  models/           Mongoose schemas
  middlewares/      protectRoute, upload handling
  utils/            pure helpers (Discogs client, prices, covers, crypto, tokens, geo, …)
  scripts/          migrations and maintenance scripts, and the migration runner
  types/            shared TypeScript types
```

### Route groups

| Prefix | Purpose |
|---|---|
| `/api/auth` | Signup, login, logout, token verification, auth config, OIDC (`/api/auth/oidc/…`) |
| `/api/users` | Profile and account changes |
| `/api/collection` | The user's collection: list, add (Discogs or manual), edit, delete, import CSV, export, stats, value, value history, value movers and one record's price history |
| `/api/wantlist` | Wantlist: list, add, remove, price check (copying from Discogs is part of `/api/discogs-sync`) |
| `/api/discogs` | Discogs search, release, master and artist lookups |
| `/api/discogs-account` | Connect, test and disconnect a user's Discogs account |
| `/api/discogs-sync` | Check the collection against Discogs, read the report, apply chosen changes |
| `/api/discover` | Upcoming releases, record shops ([`OVERPASS_URL`](configuration.md#overpass_url)), concerts (needs [`TICKETMASTER_API_KEY`](configuration.md#ticketmaster_api_key)), preferred genres |
| `/api/spotify` | Read an album from a Spotify link (needs [`SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`](configuration.md#spotify_client_id-and-spotify_client_secret)) |
| `/api/preferences` | Per-user settings (currency, language, display, location) |
| `/api/custom-fields` | Definitions of custom fields |
| `/api/notifications` | Per-user unread notifications (such as Discogs matches found for manual albums) and dismissal |
| `/api/public` | Public collections, readable without login |
| `/api/admin` | Users, background tasks and their logs |
| `/api/version`, `/api/health` | Version and build info; health probe used by Docker |

### Startup order

1. `ensureUploadDirs()`, then connect to MongoDB.
2. **Run pending migrations** ([below](#migrations)). Blocking ones finish before the next step.
3. Seed the first administrator if the [`ADMIN_*` variables](configuration.md#admin_email-admin_username-admin_password) are set and none exists.
4. Start the background scheduler.
5. Listen on `0.0.0.0:$PORT` ([`PORT`](configuration.md#port)). The log line `listening on … ready in …ms` means it is ready; the Docker health check
   calls `/api/health`.

## Data model

All collections are in one MongoDB database. The important ones:

| Model | Holds | Notes |
|---|---|---|
| `User` | Credentials or SSO identity, `isAdmin`, token version, `publicShareId`, preferences, Discogs connection (token encrypted) | Usernames are stored in lowercase and are unique |
| `Album` | The record itself: title, artist, year, genres, styles, tracklist, labels, cover, `discogsId`, `masterId` (the Discogs master, set on add, kept current by the Discogs check) | A Discogs album is **shared** between users (unique `discogsId`); a manual album belongs to one user |
| `CollectionItem` | One copy a user owns: link to the album, user, format, conditions, price cache, custom field values, local overrides, date added | The same album can be owned several times |
| `WantItem` | One wanted release of a user, with origin (`discogs` or `musivault`) and the last market data | Unique per user and release |
| `CustomFieldDefinition` | A user's custom columns | Values live on the collection item |
| `ValueSnapshot` | The collection's value over time, for the chart | Written by the price refresh task and when the collection's value changes |
| `ReleasePriceSnapshot` | The prices of a Discogs release for every condition on one day, for the price history and the value changes | Keyed by `discogsId`, not by item, so owners of the same pressing share one history; one per release per day, and only written when a price differs from the latest one, so an unchanged release adds nothing. Written when a price is fetched: adding, importing, rematching, restoring, the weekly refresh, a Discogs check apply and a single "sync price" |
| `DiscogsSyncReport` | The last Discogs check of a user | |
| `Notification` | Unread and dismissed user notifications (e.g. a Discogs match found for a manual album) | Indexed by `user`, `status` and `itemId`; cleared on rematch or deletion |
| `ExchangeRates` | Cached currency rates | Refreshed daily |
| `UpcomingRelease`, `RecordShopCache`, `ConcertCache` | Caches for Discover | Time-to-live based |
| `ImportLog` | The row-by-row log of a CSV import | |
| `AdminTaskExecution` | History of background task runs | |
| `Migration` | Which migrations have run | |

Key ideas:

- **Album vs. item.** An `Album` is the description of a release; a `CollectionItem` is *your copy*. That is why one
  Discogs record can be edited locally per user without changing it for others: a user's changes live in
  `albumOverrides` on the item.
- **Prices are cached on the item** (`priceCache`), by condition, and refreshed when older than
  [`PRICE_CACHE_TTL_HOURS`](configuration.md#price_cache_ttl_hours); [`DISCOGS_PRICE_FALLBACK`](configuration.md#discogs_price_fallback) decides what happens when Discogs has no suggestion.
- **Covers** of manual albums and locally edited records are files under `uploads/`; Discogs covers are fetched from
  Discogs.

## Discogs integration

Everything that calls Discogs goes through `utils/discogs.utils.ts` (`discogsRequest`) and the services built on it.

- **Rate limit:** Discogs allows 60 requests a minute per address, shared by every user of the instance. The client
  waits `RATE_LIMIT_MS` (1.1 s) between calls and `withRateLimitRetry` waits and retries when Discogs answers 429.
  Anything that makes many calls (a collection check, a wantlist price check, a price refresh) is therefore slow by
  design: a check of 1,500 records takes minutes.
- **Release details are cached in memory for an hour** (up to 500 releases), and a master's version list for a day, so
  browsing the versions of an album and going back costs no Discogs request. A restart empties the caches.
- **Identities:** the server's application key and secret (searching, release data), the server's personal token
  ([`DISCOGS_PAT`](configuration.md#discogs_pat), prices and the "server account"), and each user's own token (stored encrypted with
  [`ENCRYPTION_KEY`](configuration.md#encryption_key), used for their collection and wantlist). The application key and secret are
  [`DISCOGS_KEY` and `DISCOGS_SECRET`](configuration.md#discogs_key-and-discogs_secret).
- **Jobs run one at a time.** `enqueueJob` in `discogsSync.service.ts` is a single queue shared by collection
  checks and applying changes (wantlist rows included); a user can have only one queued or running job.
- **Collection check:** reads the user's Discogs collection, compares it with the Musivault collection and stores a
  report. A check never changes the collection; **apply** changes only the rows the user ticked. The same job then
  reads the wantlist (`wantlistSync.service.ts`); if that read fails the collection result is kept and the report's
  `wantlist.status` is `failed`, except that a rejected token (401) fails the whole job.
- **Wantlist:** read from Discogs into `WantItem`; records can also be added in Musivault only (`origin:
  musivault`). The check reports wants new on Discogs and wants it no longer lists (only `origin: discogs` ones,
  never removed unless ticked), and refreshes the known ones, which also makes a Musivault-only want the Discogs one.
  **apply** copies the ticked wants from a wantlist read again at that moment, with no per-want Discogs call, and
  skips a row that no longer holds. Ownership ("already in your collection") is computed when
  the list is read, by exact Discogs release id.

## Background tasks

A scheduler (`taskScheduler.service.ts`) checks every 60 seconds which tasks are due and starts them. A task is due
when its last run, successful or not, is older than its interval; failures retry with an exponential backoff (5
minutes doubling, never longer than the interval). The scheduler pauses while a background migration runs. Only one
instance of a task runs at a time. Administrators can run them from **Administration → Tasks** and read the logs.

| Task id | Interval | Does |
|---|---|---|
| `refresh-prices` | [`PRICE_CACHE_TTL_HOURS`](configuration.md#price_cache_ttl_hours) (7 days by default) | Refreshes Discogs prices of items whose price is stale |
| `check-discogs-collections` | 7 days | Runs the collection check for every connected user |
| `check-manual-albums` | 7 days | Searches Discogs for manually added albums across all users using server API keys and notifies owners when a match is found |
| `refresh-exchange-rates` | 1 day | Updates currency rates |
| `refresh-upcoming-releases` | 7 days | Updates the "On your radar" releases from MusicBrainz |

Task state and progress live in memory (and are streamed to the admin page), so a backend restart ends a running
task; the run history is stored.

## Migrations

Anything that changes **stored data** is a migration, so an update upgrades the database by itself on startup.

- They are listed in `scripts/migration-runner.ts` (`MIGRATIONS`), each with a date-prefixed id and a type:
  **blocking** (runs before the server accepts traffic, in order) or **background** (runs after startup, and pauses
  the scheduler).
- Each id is recorded in the `migrations` collection once done, so a migration never runs twice.
- Never rename or delete an id that has been released. A migration must be safe to run on data it has already changed.
- Rolling back to an older image does not undo a migration; take a database dump before updating a server you care
  about.

## Frontend

```
frontend/src/
  main.tsx, App.tsx   bootstrap, routes, layouts
  pages/              one component per screen (Collection, Wantlist, Discover, Stats, Settings, Admin…)
  components/         grouped by area (Collection, Wantlist, Price, Discover, Settings, Navigation…)
  api/                the only place that calls the backend (one file per route group)
  context, hooks/     auth, preferences, shared state
  utils/              pure logic: filtering, sorting, formatting, search matching. Tested directly
  types/              TypeScript types shared with the API shape
  locales/            en, fr, de, es, it, pt, zh: translation.json
```

- **Routing:** `/` and `/login`, `/signup`, a public `/shared/:shareId`, and the signed-in area under `/app/*`.
- **Layout:** a top menu on large screens and a bottom dock on phones. The Collection and Wantlist share the
  Collection dock entry and a switch at the top of the page.
- **Server data** is fetched through `api/` functions; pages keep their own loading and error state.
- **Language:** react-i18next, every user-visible string comes from `locales/`, with plural keys (`_one`, `_other`).
- **Logic stays out of components** where it can: sort, filter and format code is in `utils/` so it can be tested
  without rendering. Charts (Recharts) do not render in the test environment, so their data code is separate.
- It is installable as a PWA: a web manifest (`public/manifest.json`) and a minimal service worker (`public/sw.js`,
  registered by `utils/registerServiceWorker.ts`, which does nothing where service workers are refused, such as plain
  HTTP on a LAN address). The worker is network-first and only handles page navigations: it never caches `/api/` or the
  hashed bundles, and when the server cannot be reached it shows an offline page. So the app is installable but does not
  work offline. nginx serves `manifest.json` and `sw.js` with `no-cache` so an update reaches installed copies.
  The install banner, its instructions dialog and the Settings → About section live in `context/PwaInstallContext.tsx`
  and `utils/pwa.ts`; the banner stays hidden once dismissed (`musivault.pwaInstallDismissed` in `localStorage`).

## Cross-cutting rules

- **Controllers stay thin;** rules live in services and pure helpers in `utils/`, which tests can call directly.
- **Every Discogs call is rate limited** through the shared client. New code does not call Discogs with its own HTTP.
- **Secrets never reach logs:** the logger redacts known credential fields (verbosity: [`LOG_LEVEL`](configuration.md#log_level)); do not log request bodies or tokens.
- **Data changes come with a migration.**
- **User text is never trusted:** it is matched with helpers (`foldForSearch`, `normalizeString`) and escaped where
  it enters a query.
- **One owner per record:** every user-owned document stores `user`, and every query filters by it.
