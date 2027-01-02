# Configuration

Every setting Musivault reads from the environment, what it does, and what happens when it is missing.

With Docker Compose, put the values in a `.env` file next to `docker-compose.yml`
(`cp .env.example .env`); Compose passes them to the containers. Run without Docker, the backend reads
`backend/.env`. After changing a value, recreate the container (`docker compose up -d`); `restart` alone does
not re-read `.env`.

> **Keeping this page true.** It is written from the code (`process.env` in `backend/src`, the two compose files
> and the nginx entrypoint). A change that adds, renames or changes the meaning of a variable updates this page,
> `.env.example` and both compose files in the same pull request.

Contents: [Quick reference](#quick-reference) · [Required](#required) · [Security and sessions](#security-and-sessions) ·
[Network and reverse proxy](#network-and-reverse-proxy) · [Accounts and sign-in](#accounts-and-sign-in) ·
[Discogs](#discogs) · [Other integrations](#other-integrations) · [Logging, time and build info](#logging-time-and-build-info) ·
[Frontend container](#frontend-container) · [Running as a non-root user](#running-as-a-non-root-user) · [Variables that look like settings but are not](#variables-that-look-like-settings-but-are-not) ·
[Examples](#examples)

## Quick reference

| Variable | Needed? | Default | Used for |
|---|---|---|---|
| [`MONGO_URI`](#mongo_uri) | yes | Compose: `mongodb://mongodb:27017/musivault` | Database connection |
| [`JWT_SECRET`](#jwt_secret) | yes | Compose: the value of `SESSION_SECRET` | Signs login tokens |
| [`SESSION_SECRET`](#session_secret) | Compose only | none | Fallback value for `JWT_SECRET` |
| [`DISCOGS_KEY`](#discogs_key-and-discogs_secret), [`DISCOGS_SECRET`](#discogs_key-and-discogs_secret) | yes, for Discogs search | none | Searching Discogs and adding records |
| [`DISCOGS_PAT`](#discogs_pat) | no | none | Per-condition prices; the server's Discogs account |
| [`ENCRYPTION_KEY`](#encryption_key) | no | none | Connecting personal Discogs accounts |
| [`PORT`](#port) | no | `3000` (Compose host port) | Where the app is reachable |
| [`NODE_ENV`](#node_env) | no | `production`, set by the compose file | Secure cookies, proxy trust, CORS default |
| [`TRUST_PROXY`](#trust_proxy) | no | on, except in development | Real client address behind a proxy |
| [`CORS_ORIGINS`](#cors_origins) | no | none | Frontend and API on different hosts |
| [`FRONTEND_URL`](#frontend_url) | with SSO behind a proxy | `http://localhost:5173` | Where SSO sends the browser back |
| [`SIGNUP_ENABLED`](#signup_enabled) | no | `true` | Public registration |
| [`LOCAL_AUTH_ENABLED`](#local_auth_enabled) | no | `true` | Local password login and signup |
| [`ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`](#admin_email-admin_username-admin_password) | no | none | First administrator |
| [`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI`, `OIDC_PROVIDER_NAME`](#single-sign-on-oidc) | no | none, `SSO` | Single sign-on |
| [`PRICE_CACHE_TTL_HOURS`](#price_cache_ttl_hours) | no | `168` | How long a price stays fresh |
| [`DISCOGS_PRICE_FALLBACK`](#discogs_price_fallback) | no | `false` | Market-floor price estimate |
| [`TICKETMASTER_API_KEY`](#ticketmaster_api_key) | no | none | Concerts near you |
| [`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`](#spotify_client_id-and-spotify_client_secret) | no | none | Import from a Spotify link |
| [`OVERPASS_URL`](#overpass_url) | no | three public servers | Record-shop lookups |
| [`LOG_LEVEL`](#log_level) | no | `info` | Log detail |
| [`TZ`](#tz) | no | `UTC` | Log timestamps |
| [`IMAGE_TAG`](#image_tag) | no | `latest` | Which image to run |
| [`BACKEND_HOST`, `BACKEND_PORT`](#backend_host-and-backend_port) | no | `musivault-backend`, `5000` | Where the frontend container sends `/api` |

## Required

### `MONGO_URI`

Connection string of the MongoDB database. The backend does not start without it. The compose files default to the
bundled `mongodb` service (`mongodb://mongodb:27017/musivault`). To use your own server, point it there, for
example `mongodb://user:password@db.example.com:27017/musivault?authSource=admin`. The URI is never written to the
logs.

The maintenance scripts in `backend/src/scripts` fall back to `mongodb://localhost:27017/musivault` when it is unset.

### `JWT_SECRET`

The key that signs login tokens. A token is valid for **15 days** and is kept in an HTTP-only cookie named `jwt`.
Without a secret, every login and every authenticated request fails.

Generate one with `openssl rand -base64 32` and keep it stable: **changing it signs every user out**, nothing
else. It is deliberately separate from [`ENCRYPTION_KEY`](#encryption_key).

In the compose files it defaults to `SESSION_SECRET`, so setting `SESSION_SECRET` alone is enough there.

### `SESSION_SECRET`

Only the compose files use it: it is the fallback for `JWT_SECRET` (`JWT_SECRET=${JWT_SECRET:-${SESSION_SECRET}}`).
The backend code itself never reads it, apart from keeping it out of the logs. Set `SESSION_SECRET` and leave
`JWT_SECRET` out, or set `JWT_SECRET` directly. Without Docker, set `JWT_SECRET`.

### `DISCOGS_KEY` and `DISCOGS_SECRET`

The consumer key and secret of a Discogs application. They are the server's identity towards Discogs and power
searching, the release and artist pages, and adding records. Create them under
[Discogs → Settings → Developers](https://www.discogs.com/settings/developers).

Without them the app starts, but Discogs requests fail. Both are needed together. The secret is never written to the
logs.

## Security and sessions

### `ENCRYPTION_KEY`

Optional. It encrypts secrets stored in the database, today the Discogs tokens users connect in Settings
(AES-256-GCM, key derived from this value). Generate one with `openssl rand -hex 32`.

- **Not set:** the *Discogs* section in Settings and the Wantlist page say that Discogs sync isn't turned on. Members
  are told to ask an administrator. Administrators are told to set this variable, and Settings shows them a checklist
  of it, [`DISCOGS_KEY` and `DISCOGS_SECRET`](#discogs_key-and-discogs_secret) and [`DISCOGS_PAT`](#discogs_pat) with
  which are set (never their values). Nothing else changes: wants added in Musivault and the wantlist price check
  still work.
- **Changed or lost:** every stored Discogs token becomes unreadable, so every connected account is disconnected
  and has to reconnect. Unlike `JWT_SECRET`, treat it as permanent and back it up.

**Lost your key?** There is no way to recover or re-encrypt the old tokens without it. Set a new one and restart. Each
connected user is then asked to reconnect in Settings → Discogs, in Settings and on the Wantlist page, and background
checks skip them until they do. Nothing else is lost: collections, wantlists and logins don't use this key. Tokens
that Discogs no longer accepts (revoked, regenerated or expired) are handled the same way, and a user who regenerates
theirs just connects again with the new one. If you rotate the key on purpose, expect the same reconnect.

### `NODE_ENV`

`production` in the standard `docker-compose.yml`, which is what a normal installation runs, and `development` in
`docker-compose.dev.yml`, which only people working on the code use. You do not need to set it. It changes:

- the auth cookie gets the `Secure` flag, so it is only sent over HTTPS (a plain `http://` address other than
  `localhost` will not keep you logged in);
- [`TRUST_PROXY`](#trust_proxy) is on;
- the [CORS](#cors_origins) default is strict;
- development additionally accepts requests from `localhost` and private-network addresses on any port.

Leave it as the compose file sets it unless you are developing.

## Network and reverse proxy

How a request travels: the browser talks to the **frontend container** (nginx, port 80 inside, [`PORT`](#port) on
the host). nginx serves the web app and proxies `/api` and `/uploads` to the **backend container** (port 5000).
You normally put your own reverse proxy (Caddy, Traefik, nginx) or TLS terminator in front of the frontend
container only. See [architecture](architecture.md#request-flow).

### `PORT`

Two different things share the name:

- In `.env` for Compose, `PORT` is the **host port** of the frontend container (`"${PORT:-3000}:80"`). Open the
  app at `http://localhost:3000` by default.
- Inside the backend container it is fixed at `5000` by the compose file, and if unset the backend falls back to
  `5001` (the development default).

Change the host port by setting `PORT` in `.env`; do not edit the backend's.

### `TRUST_PROXY`

Whether the backend trusts one proxy hop (`X-Forwarded-For`, `X-Forwarded-Proto`), so logs, audit lines and login
rate limits see the real client address instead of the nginx container's. It is **on** in the standard installation and off in
development unless `TRUST_PROXY=true` (the dev compose file sets it). You rarely need to touch it.

If you run the backend directly on the internet with no proxy in front, a client could forge those headers; keep a
proxy in front.

### `CORS_ORIGINS`

Which other websites may call the API from a browser.

You do **not** need it in the normal setup: the app and the API are reached through the same address, so requests
are same-origin and are accepted by default, including behind your own reverse proxy and HTTPS. Set it only when the
web app is served from a *different* host than the API.

| Value | Effect |
|---|---|
| unset, standard installation | Only same-origin requests (the request's `Origin` names the host it was sent to) |
| `https://a.example.com,https://b.example.com` | Those origins, plus same-origin |
| `*` | Any origin, with credentials. Convenient for development, not for a public server |
| unset, development | Same-origin, `localhost` and private-network addresses on any port |

A refused origin gets `500 Not allowed by CORS` and the browser shows a generic network error (for example
"Cannot reach the server"). The effective list is printed at startup (`cors origins: …`).

### `FRONTEND_URL`

Where the browser is sent after an SSO login (`<FRONTEND_URL>/app`, or `<FRONTEND_URL>/login` when sign-in failed). It is **not** used for CORS. Set it
to the address people use, for example `https://music.example.com`, when you use [SSO](#single-sign-on-oidc);
otherwise it is not needed. Default `http://localhost:5173`; an invalid value is logged and the default is used.

## Accounts and sign-in

### `SIGNUP_ENABLED`

`false` closes public registration: the signup page is hidden and `POST /api/auth/signup` is rejected. Anything else,
or unset, leaves it open. Existing users and SSO sign-in are unaffected. Administrators can still add users from the
Administration page.

### `LOCAL_AUTH_ENABLED`

`false` disables local password login and signup (`POST /api/auth/login` and `POST /api/auth/signup` return `403`, and
the login page hides the local form to show only the SSO button). Only takes effect when [OIDC](#single-sign-on-oidc)
is configured; if OIDC is not configured, local authentication stays enabled so the instance cannot become unreachable.
Set it back to `true` if your identity provider is unavailable and you need to sign in with a local break-glass account.

### `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`

Create the first administrator at startup. All three must be set, and the account is created only if **no
administrator exists yet**, so leaving them in place is harmless but pointless: **remove them after the first start**
(the password sits in your `.env` otherwise). To make a later user an administrator, use the Administration page.
The password is never written to the logs.

### Single sign-on (OIDC)

Any OpenID Connect provider (Authentik, Keycloak, …) works. SSO is on when `OIDC_ISSUER`, `OIDC_CLIENT_ID` and
`OIDC_CLIENT_SECRET` are all set.

| Variable | Meaning |
|---|---|
| `OIDC_ISSUER` | Issuer URL of the provider (its discovery document is read from it) |
| `OIDC_CLIENT_ID` | Client ID registered for Musivault |
| `OIDC_CLIENT_SECRET` | Client secret (never logged) |
| `OIDC_REDIRECT_URI` | The callback the provider sends users back to: `https://<your-address>/api/auth/oidc/callback`. Register exactly this URL with the provider |
| `OIDC_PROVIDER_NAME` | Label on the login button. Default `SSO` |

Also set [`FRONTEND_URL`](#frontend_url). A complete walk-through of a provider is outside this page; the
redirect URI must match on both sides character for character.

## Discogs

### `DISCOGS_PAT`

A Discogs **personal access token** for the *server's* Discogs account (create it under Discogs → Settings →
Developers; the account needs seller settings for price suggestions). It is used for:

- **Per-condition prices**: Discogs only returns price suggestions to a seller. Keep the Discogs seller currency on
  USD and choose your display currency in Musivault's settings.
- **"Use the server's Discogs account"**: administrators can connect Settings → Discogs to it without pasting a
  token (needs [`ENCRYPTION_KEY`](#encryption_key)).
- Discogs checks of an account that is connected to the server's account, which then reads the collection of the Discogs user that owns the token.

Without it, prices (unless [`DISCOGS_PRICE_FALLBACK`](#discogs_price_fallback) is on) and the server-account option
are unavailable; everything else works. The token is never written to the logs.

### `PRICE_CACHE_TTL_HOURS`

How long a fetched price counts as fresh. Default `168` (7 days). A positive whole number of hours; anything else
falls back to the default. It also sets how often the scheduled **Refresh prices** task runs, so a shorter value
means more Discogs requests. See [architecture](architecture.md#background-tasks).

### `DISCOGS_PRICE_FALLBACK`

When Discogs has no price suggestions for a release (typically no seller account), use the cheapest current
marketplace listing instead. The fallback is stored in USD and applied to every condition grade, so it is an
estimate. Accepts `1`, `true`, `yes`, `on` (any case); default off. Normal prices stay in charge whenever they work.

## Other integrations

### `TICKETMASTER_API_KEY`

The **Consumer Key** of a [Ticketmaster Discovery API](https://developer.ticketmaster.com) app (not the secret).
Powers *Shows near you* in Discover. The free tier is 5,000 calls a day; results are cached per area for 6 hours and
refreshed only when someone opens the page. Unset hides the section.

### `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`

Credentials of a Spotify app (client-credentials flow, no redirect URI). They enable pasting a Spotify album link in
the search field to prefill the manual-add form. Both are needed; if either is empty the import is switched off.

### `OVERPASS_URL`

Overpass API endpoint for finding record shops (OpenStreetMap). By default three public servers are tried in order,
because the main one is often down. Set it to pin one endpoint, for example your own instance.

## Logging, time and build info

### `LOG_LEVEL`

`fatal`, `error`, `warn`, `info`, `debug` or `trace`. Default `info` (`debug` in the dev compose file). `debug` adds
per-item traces: Discogs lookups, CSV import rows, price progress. Credentials are redacted from logs at every
level. Read the logs with `docker compose logs -f backend`.

### `TZ`

IANA time zone for log timestamps (`America/Montreal`). Default `UTC`. Compose only; it does not change how dates are
stored or shown in the app.

### `IMAGE_TAG`

Compose uses it to pick the image (`ghcr.io/jeanball/musivault/{backend,frontend}:${IMAGE_TAG}`): `latest`, a version
such as `1.16.2`, `beta`, or `nightly`. The backend also reports it as the release channel in the footer and
`/api/version`. Pin a version for a server you do not want changing under you. See
[Docker images](../README.md#docker-images).

### `APP_VERSION`

Set by the image build to the app version; you never set it. Without it (development) the backend reads the
`VERSION` file.

## Frontend container

### `BACKEND_HOST` and `BACKEND_PORT`

Where the frontend's nginx sends `/api` and `/uploads`. The compose files default to `musivault-backend` (the backend
container's name) and `5000`; the image itself falls back to `backend` when run without Compose. Change them only if you rename the backend service or
run it elsewhere. They are filled into the nginx configuration at container start, so changing them needs the
frontend container recreated.

## Running as a non-root user

By default both containers start as root; the backend then drops to user `1001` on its own. To run them without root
from the start, give them a user in `docker-compose.yml`. This also allows dropping every capability:

```yaml
  backend:
    user: "1001:1001"
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
  frontend:
    user: "101:101"
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
```

Any user and group ID works. The backend's `logs` and `uploads` folders must belong to the one you choose, and the
container can no longer fix that itself, so set it once on the host, before the first start or when you change user:

```bash
mkdir -p logs uploads
sudo chown -R 1001:1001 logs uploads
```

If a folder is not writable, the backend stops and names it. The frontend needs no folder. It still listens on port
80, which Docker allows a non-root user to do; some other platforms do not. The database container is not affected.

## Variables that look like settings but are not

| Name | What it is |
|---|---|
| `MONGO_INITDB_DATABASE` | The MongoDB image's own setting, in the compose file |
| `API_URL` | Mentioned in a frontend type file as a variable that is always undefined; there is no setting |

## Examples

### Minimal: home server, local accounts

```env
SESSION_SECRET=<openssl rand -base64 32>
DISCOGS_KEY=...
DISCOGS_SECRET=...
ADMIN_EMAIL=you@example.com
ADMIN_USERNAME=admin
ADMIN_PASSWORD=<strong password>   # remove after the first start
SIGNUP_ENABLED=false
```

### Behind a reverse proxy with HTTPS

Point the proxy at the frontend container (host port `PORT`), terminate TLS there, and keep the defaults:
same-origin requests need no `CORS_ORIGINS`.

```env
PORT=3000                      # the proxy forwards https://music.example.com to this port
FRONTEND_URL=https://music.example.com   # only needed for SSO
```

### Frontend and API on different hosts

```env
CORS_ORIGINS=https://music.example.com
```

### Prices, Discogs accounts and extras

```env
DISCOGS_PAT=...                # server account, per-condition prices
ENCRYPTION_KEY=<openssl rand -hex 32>   # lets users connect their own Discogs account
TICKETMASTER_API_KEY=...
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
```
