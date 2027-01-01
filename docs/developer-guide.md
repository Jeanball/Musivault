# Developer guide

Everything you need to change Musivault: run it, find your way, write the code the way the project does, test it,
and get it merged. The short rules are in [CONTRIBUTING.md](../CONTRIBUTING.md); this page is the long version. For
the big picture read [architecture](architecture.md) first, and keep [configuration](configuration.md) at hand for
environment variables.

> **Keeping this page true.** A change to the tooling, the workflow or a convention updates this page in the same
> pull request.

Contents: [Run it locally](#run-it-locally) · [Repository layout](#repository-layout) · [Everyday commands](#everyday-commands) ·
[Conventions](#conventions) · [Recipes](#recipes) · [Testing](#testing) · [Documentation](#documentation) ·
[Branches, commits and pull requests](#branches-commits-and-pull-requests) · [CI and releases](#ci-and-releases)

## Run it locally

You need **Node.js 24** (`.nvmrc`; `nvm use`), npm, and a MongoDB 7 on `localhost:27017` (a local install, or
`docker run -d -p 27017:27017 mongo:7`).

```bash
git clone https://github.com/<you>/Musivault.git && cd Musivault
npm run install:all            # root, frontend and backend dependencies
cp .env.example backend/.env   # then edit it, see below
npm run dev                    # backend on :5001 (nodemon), frontend on :5173 (Vite)
```

`backend/.env` needs at least:

```env
MONGO_URI=mongodb://localhost:27017/musivault
JWT_SECRET=any-long-random-string
DISCOGS_KEY=...          # from discogs.com/settings/developers
DISCOGS_SECRET=...
```

Add `DISCOGS_PAT`, `ENCRYPTION_KEY`, `ADMIN_*` and the rest as you need them; every variable is in
[configuration](configuration.md). Open `http://localhost:5173`, sign up, or create an administrator with the
`ADMIN_EMAIL`, `ADMIN_USERNAME` and `ADMIN_PASSWORD` variables and restart the backend.

- The Vite dev server proxies `/api` and `/uploads` to the backend on `:5001`. In development the backend also
  accepts requests from `localhost` and private-network addresses, so the Vite "Network" URL works from your phone.
- **Every save in `backend/src` restarts the backend** (nodemon), which also ends any background task or Discogs job
  that is running. Do not edit the backend while one is running that you want to finish.
- The whole stack in Docker, built from your checkout: `docker compose -f docker-compose.dev.yml up --build`.
- Do not point a development backend at a database you care about without a dump; startup runs migrations.

## Repository layout

```
backend/            Express API (TypeScript). src/ is described in architecture.md
frontend/           React app (TypeScript, Vite)
docs/               this documentation, and screenshots/ used by the README
scripts/            version bump, release, screenshots
.github/            CI workflows, issue and pull request templates, Dependabot
docker-compose.yml  the standard installation, from the published images
docker-compose.dev.yml  development stack built from the checkout
VERSION, CHANGELOG.md   current version, release notes
```

## Everyday commands

From the repository root:

| Command | Does |
|---|---|
| `npm run dev` | Backend and frontend with reload |
| `npm run check` | **Lint, tests and build for both sides. This is what CI runs; run it before pushing** |
| `npm run lint` / `test` / `build` | One step for both sides |

Inside `frontend/` or `backend/`: `npm run lint`, `npm run test:run` (once) or `npm test` (watch), `npm run build`.
The frontend build is `tsc -b && vite build`, the backend's is `tsc`, so type errors fail the build.

## Conventions

### Code

- **TypeScript everywhere**, no `any`: the backend lint fails on it. Catch variables are `unknown`, narrowed with `axios.isAxiosError(err)` or `err instanceof Error`; test doubles that only fake part of a model are cast `as never`.
- **Backend:** routes → controllers → services → models. Controllers read the request and shape the answer; the
  rules live in services; pure helpers go in `utils/`. See [architecture](architecture.md#the-backend).
- **Discogs:** only through `discogsRequest` and the services around it, never your own HTTP call. The client paces
  requests (60 a minute is shared by the whole server) and retries on 429. A feature that makes many calls runs as a
  background job and says so in the UI.
- **Logging:** the `logger` (pino): `logger.info({ id }, 'what happened')`, errors as `logger.error({ err }, msg)`.
  Never log tokens, passwords or whole request bodies; the logger redacts known fields, which is a safety net, not
  a licence.
- **Per-user data:** every query on user data filters by the user. Add an index when you add a field you query by.
- **Frontend:** pages in `pages/`, pieces in `components/<area>/`, backend calls only in `api/`, logic that can be
  pure in `utils/`. Styling is Tailwind and daisyUI classes.
- **Secrets and data:** never commit `.env`, tokens, database dumps or real user data. Test data is invented.

### Translations

Eight languages: `en`, `fr`, `de`, `es`, `it`, `pt`, `zh`, `ja`, in `frontend/src/locales/<lang>/translation.json`.

- **Every new user-visible string goes into all eight files**, in the same place, not only English.
- Use `t('section.key')` (react-i18next). Plurals use `_one` and `_other` suffixes (Chinese has only `_other`) and a
  `count` argument.
- Keys are grouped by feature (`wantlist.*`, `settings.*`). Reuse `common.*` before adding a near-duplicate.
- Translations are also maintained on [Weblate](https://hosted.weblate.org/projects/musivault/); a rough machine
  translation from you is fine, translators refine it.

### Data and migrations

A change to **stored data** (renaming a field, backfilling, adding a unique index that existing data may break) needs
a migration so a deployed server upgrades itself on startup.

1. Write the script in `backend/src/scripts/` as an exported function, safe to run twice, with a test.
2. Register it in `MIGRATIONS` in `scripts/migration-runner.ts` with a date-prefixed id
   (`2026-12-03_manual-album-owners`), a description, and a type: `blocking` if the app is wrong without it,
   `background` for slow work.
3. **Never rename or remove an id that has been released**; ids are how the database remembers what ran.

A new collection or a new optional field normally needs no migration: Mongoose creates it on first write.

### Comments

- Exported functions, types and modules get a `/** */` summary: what it does, plus what the signature cannot say
  (side effects, rate limits, when it throws, a caller's trap). No `{type}` in `@param`; add `@param` or `@returns`
  only when the name and type do not explain it.
- Inline `//` comments say **why** (a constraint, a workaround, an ordering, an issue link), not what the next line does.
- If a test pins down a behaviour, say it in the function's doc comment too.
- Improve the comments of the functions you touch, in the same pull request. Do not open a comments-only pull request.

## Recipes

### Add an API endpoint

1. Put the logic in a service (`backend/src/services/<area>.service.ts`) and test it.
2. Add a controller function that validates input, calls the service and answers. Map known failures to status
   codes (400 bad input, 401, 404, 409 conflict); let unexpected ones return 500 with a logged error.
3. Add the route in `routes/<area>.route.ts`, behind `protectRoute` unless it is public. Register a new route file in
   `server.ts`.
4. Add the call in `frontend/src/api/<area>.ts`, with types in `frontend/src/types/`.
5. Update the [route table](architecture.md#route-groups) if you added a group.

### Add a page

1. `frontend/src/pages/<Name>Page.tsx`, a route in `App.tsx`, a menu entry in `components/Navigation/Navbar.tsx`
   (top menu and, if it earns a place, the phone dock; there are only five dock cells).
2. All text through `t()`, in seven languages.
3. Put filtering, sorting and formatting in `utils/<name>.ts` and test it there.
4. Describe it in the [user guide](user-guide.md).

### Add an environment variable

Read it in one place (`config/` or the service that owns it), give it a safe default or fail clearly, and then, in
the same pull request: add it to [configuration](configuration.md), `.env.example`, `docker-compose.yml` and
`docker-compose.dev.yml` (and the README table if it is something every operator sets).

### Add a background task

Define it in `services/adminTasks.service.ts` with an id, an interval and a `run` that reports progress; the scheduler
and the admin page pick it up. Add it to the [task table](architecture.md#background-tasks). Make it safe to be
interrupted by a restart.

## Testing

Both sides use **Vitest**; run everything with `npm run test` at the root.

- Tests sit **next to the code**: `thing.ts` and `thing.test.ts`.
- **Every fix and every feature ships with tests.** A test for a bug **must fail without the fix**: write it, see
  it fail, apply the fix, see it pass.
- **Backend:** mock what the service talks to with `vi.mock` (models, logger, other services), then test the
  behaviour. `backend/src/services/discogsApply.stop.test.ts` and `wantlist.service.test.ts` are good models. Do not
  call the real Discogs or a real database in a unit test.
- **Frontend:** `@testing-library/react` with jsdom. Test what a user sees and does (`getByRole`, `within`), mock
  `api/` modules, not `fetch`. Put logic in `utils/` and test it without rendering.
- **Charts do not render** under jsdom (Recharts). Pull the data and format code out into a pure helper
  (`utils/valueHistoryChart.ts` is the pattern), test that, and check the drawn chart by eye.
- **Container entrypoints:** `backend/src/docker/entrypoints.test.ts` runs both with stubbed programs. Extend it
  when you change one. It does not start a container, so also build and run the images.
- **Also try it for real** when the change is something you can use: run the app and the exact steps a user would take.
  Say what you ran in the pull request, and which parts you checked by hand only.
- Do not make a test depend on the date, the order of unsorted results, or the network.

## Documentation

Documentation is part of the change, exactly like tests. **A pull request that changes behaviour, a setting, an
endpoint, a screen or a convention updates the matching page in the same pull request.** The pull request template has
a checkbox for it, and a reviewer may ask for it.

| If you change… | Update |
|---|---|
| an environment variable | [configuration](configuration.md), `.env.example`, both compose files |
| something a user sees or does | the [user guide](user-guide.md), and the README feature list if it is a headline feature |
| a service, model, route group, task or cross-cutting rule | [architecture](architecture.md) |
| tooling, workflow or a convention | this page, and `CONTRIBUTING.md` if it is a rule contributors must follow |
| anything noticeable to operators | a line in `CHANGELOG.md` under `## [Unreleased]` |

Write for the reader who has not seen your pull request: say what is true now, not what changed. Check what you
write against the code; a sentence that is wrong is worse than a missing one.

**Staying current.** Other people's changes keep landing. When a merged change, yours or not, touches documented
behaviour and the docs were not updated with it, fix the page in a **separate `docs:` commit** that names the change
(`docs(config): document CORS_ORIGINS, added in #84`), so it can be reviewed and reverted on its own. Before you open
a pull request that edits docs, read what changed on `develop` since you branched and make sure the pages still match.

## Branches, commits and pull requests

1. **Fork** the repository and add the original as `upstream`:
   `git remote add upstream https://github.com/Jeanball/Musivault.git`.
2. **Branch from the latest `develop`**: `git fetch upstream && git switch -c fix/<topic> upstream/develop`
   (`feature/<topic>` for features, `docs/<topic>` for documentation).
3. **Commit with [Conventional Commits](https://www.conventionalcommits.org/)**, a scope, lowercase and imperative:
   `fix(discogs): build artist albums from the artist endpoint`, `feat(price): show a release value before adding it`.
   One concern per commit, so each can be reviewed and reverted on its own. A pull request may carry several related
   commits; unrelated changes go in separate pull requests.
4. **Update `CHANGELOG.md`** under `## [Unreleased]`, one line per change, in the style of the existing entries.
   Never change `VERSION` or the `package.json` versions; the maintainer releases.
5. **Run `npm run check`.**
6. **Open the pull request against `develop`, not `main`**, and fill in the template: what and why, what you verified,
   and the checklist. Add screenshots for anything visual, and link the issue (`Fixes #123`).
7. **A bigger feature:** open an issue first describing the problem and the plan, then build it in small, opt-in
   steps, so each pull request is easy to review. Keep your fork's `develop` in sync:
   `git switch develop && git merge --ff-only upstream/develop && git push origin develop`.

## CI and releases

- **CI** (`.github/workflows/ci.yml`) runs lint, tests and build for the frontend and the backend on every pull
  request and on pushes to `develop`. It must be green to merge.
- **Docker images** (`docker-publish.yml`): every push to `develop` builds and publishes the **`nightly`** images to
  `ghcr.io/jeanball/musivault/{backend,frontend}`; a version tag (`vX.Y.Z`) publishes the release images and
  `latest`. A merge to `develop` is only usable as `nightly` once that build has finished.
- **Releases** are cut by the maintainer: bump the version (`npm run version:patch|minor|major`, which updates
  `VERSION`, the package files and the changelog), merge `develop` into `main`, and tag and push from `main`
  (`scripts/release.sh`). Contributors do none of this.
- **Supply chain:** GitHub Actions are pinned by commit hash and updated by Dependabot with a cooldown; the
  backend image has no npm in it.
