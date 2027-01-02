# Changelog

All notable changes to Musivault will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Check manually added albums against Discogs every week (`check-manual-albums`) for every user, using the server's Discogs API keys without requiring a connected Discogs account: strict matching (catalogue number, then master, then orphan release) creates a notification in a new **Notifications** page directly in the account menu (which also centralizes pending Discogs sync changes and drives the navigation badge) without changing any record automatically; clicking a notification opens the album with a compact banner that reuses the rematch flow (now also supported on orphan release pages), and manual albums gain a **Link to Discogs** button for on-demand matching that clears `manualValue`, cleans up the orphaned manual album and local cover, and keeps conditions, custom fields and date added
- Add Japanese as an interface language, selectable in Settings
- Show what you already own while searching and browsing: a search result and a pressing on an album's versions list say "In your collection" when it is one of your copies, an album's versions list and a release page link to your copies, and a release page disables the formats you already own; "You own this album" and "another pressing" are matched by artist and title (and must fit the record's format, so a 7" is not counted on the LP of the same title, nor a promo or sampler credited to the retail album), so they are a guess; an artist's page shows a single or other non-album release you own without "Show all releases"
- Show the label with its catalogue number, the country, the release date, the genres and styles and the tracklist on a release's page, with Discogs and Spotify buttons like the album page has, so similar pressings can be told apart before one is added
- Open a release's page from a version on an album's versions list instead of adding it to the collection there: the page shows its details and is where the pressing is added to the collection or the wantlist (rematching a collection item still picks the version on the list); every pressing gets its own row with its catalogue number, where pressings with the same year, label and format used to be merged into one
- Find a record you own when its pressing is titled differently from the album (e.g. "Realm Of Chaos" and "Realm Of Chaos (Slaves To Darkness)"): the Discogs master id is now stored with a record when it is added, and "Check now" and the weekly check fill it in silently for records in your Discogs collection, at no extra Discogs calls; records without it are matched by artist and title as before
- Offer to remove a want when that release is added to the collection from its page or by scanning a barcode (keeping it is one click, since a better copy may still be wanted); one copied from Discogs says to remove it on Discogs
- Add a heart beside each version on an album's versions list to put that pressing on the wantlist, next to adding it to the collection; it works without a connected Discogs account, a filled heart removes a want kept only in Musivault, and one copied from Discogs shows as wanted
- Add a `docs/` folder with a configuration reference for every environment variable, an architecture overview, a user guide and a developer guide, and ask pull requests to keep them up to date
- Show on the Wantlist which wanted records are already in your collection, with the condition of each copy and a link to it, and which have another pressing of the same album in it (matched by artist and title, so it is a guess); wanted records are never removed for being owned, since a better copy may still be wanted, and "Hide records I own" leaves the owned ones out
- Sort the wantlist by artist, title, year, format, label, date added or lowest price, in either direction, remembered for the browser session like the collection's sort, and filter it by format, by wants with copies for sale and by wants kept only in Musivault
- Add a "Check prices" button to the Wantlist page: it asks Discogs, in the background and about once a second per record, how many copies are for sale and the lowest asking price (without shipping, in your currency when Discogs offers it), and shows them on each record with the date of the check; it works without a connected Discogs account
- Add an "Add to wantlist" button to the release page: the want is kept only in Musivault, marked "Musivault only" and removable, and becomes the Discogs one when the next check finds it on your Discogs wantlist
- Add a Wantlist menu item on desktop and a Collection / Wantlist switch at the top of both pages on phones, whose bottom bar has no room for a sixth entry; Collection stays the default page
- Add a Wantlist page with search (artist, title, label, catalogue number, year, format, genre, style), sorting, and a "Copies for sale" and an "All pressings" link on each record that open the Discogs marketplace, cheapest first
- Check your Discogs wantlist with "Check now" in Settings, together with the collection (a few more Discogs calls): the report lists wants that are new on Discogs (ticked) and wants Discogs no longer lists (unticked, only ones copied from Discogs), and counts the ones kept only in Musivault; Apply copies or removes the ticked rows without calling Discogs again, the weekly check and the navbar badge include them, and wants already here are refreshed and, if kept only in Musivault, linked to Discogs. If the wantlist can't be read, the collection result is kept. This replaces the "Update from Discogs" button on the Wantlist page
- Show the artist under the title on the master versions page
- Add a "Refresh all" button to the "Updated on Discogs" list of the Discogs check, which refreshes the listed records one after another and stops if Discogs stops answering
- List records whose title, artist, year, genres, styles or labels changed on Discogs in the Discogs check, with a "Refresh" button for each; covers and tracklists are not compared
- Show the commit and its date in the footer of development, nightly and other pre-release builds, for example `v1.16.2 (dev · 0e338c2 · 2026-11-28)`; in local development they come from Git, update on reload without a backend restart, and uncommitted changes are marked `+changes`
- Add and edit users from the Administration page: an "Add user" dialog (username, email, password, administrator) and an edit dialog for the username, email, password and role of an existing user
- Record security events as structured `audit` lines in the server log, with the client address: logins and signups (a failed login says whether the user exists, never what was typed), throttled login attempts, user creates, edits (which fields changed, not their values, and a role change as `user->admin` or `admin->user`) and deletes, non-administrators calling admin routes, and manual task runs

### Changed
- Type the backend's remaining `any`s (catch variables, search results, user ids, the migration and audit scripts) and make `no-explicit-any` a lint error instead of a warning, so no new one gets in
- Clear the frontend's remaining lint warnings: effects that run on mount no longer list the translation function (a new `useLatest` hook reads the current one, so nothing re-fetches or re-subscribes when the language is switched), and the collection context's hook moves to its own file so Fast Refresh works on the provider
- Show the commit date instead of the build date in Settings → About; `/api/version` now returns `commitDate` (was `buildDate`), `dirty`, and `null` for an unknown commit or date
- Run on Node 24 (the active LTS, Node 20 has reached end of life): `.nvmrc`, `engines`, both Dockerfiles and the CI workflow
- In production with no `CORS_ORIGINS` set, accept only same-origin requests instead of any origin; the standard deployment is same-origin regardless and is unaffected, a deployment that puts the frontend and the API on different origins with nothing unifying them now needs to set `CORS_ORIGINS` explicitly
- Pin the GitHub Actions to commit hashes, bump the ones in the Docker publish workflow, and give Dependabot a 7-day cooldown
- Stop publishing a `sha-<commit>` image tag on every merge (each one stayed in the registry forever); the commit is in the image's `commit` and `org.opencontainers.image.revision` labels
- Skip the Docker build on docs-only pull requests and cancel a superseded pull request build; the `develop` image tag is unchanged (it comes from the branch name)
- Remove npm from the backend image (the app starts with `node`) and add a health check to the frontend image
- Remove the unused `express-validator`, `@types/bcryptjs` and `@types/uuid` from the backend, and the unused `stopTaskScheduler` and `getRunningTaskState`
- Apply the OS security updates (`apk upgrade`) when building the backend and frontend images
- Update `i18next` to 27 and `react-i18next` to 18 (the old `i18next` has a prototype-pollution advisory), and fix the `cross-spawn` advisory in both lockfiles

### Fixed
- Start both images as any non-root user (`user:` in compose), also with every capability dropped: the backend skips its ownership fix and user switch and names a folder it cannot write, and the frontend keeps its nginx configuration, pid and temporary files in `/tmp`; started as root, as before, nothing changes
- Hide Discogs' placeholder `none` catalogue number on an album's versions list, matching how release and album pages already display it
- Fix login failing with `Not allowed by CORS` when the web app is served on a port other than 80 or 443, such as the default `docker-compose.yml` on port 3000 or a LAN address: nginx now forwards the `Host` header with its port, so the same-origin check added in the CORS fix compares the same host as the browser's `Origin`
- Say why the login does not work when the password was right but the browser did not keep the session: over plain HTTP at an address other than `localhost` (the login cookie is HTTPS-only), or with cookies blocked, the login page used to go back to itself with no message; it now shows a message that says to use HTTPS or allow cookies
- Match a CSV import row without a release ID to a release of its format: a row naming `Vinyl`, `CD`, `Cassette` or a size such as `7"` no longer lands on a DVD, a CD single or a 7" promo of the same title, and a promo, test pressing or unofficial release is never guessed from a title and an artist: it is matched by release ID or catalogue number, or when the row's Format names it (`Vinyl, Promo`), and a row only such a pressing matches is reported as not found (#93)
- Prefer the searched artist to one that only contains the name when matching a CSV import row without a release ID: "The Australian Pink Floyd Show" is no longer chosen for "Pink Floyd" when it is the one with a CD (#93)
- Save a CSV row that names a format Discogs lists, such as `Cassette`, under that format; it was saved as `Vinyl` whenever the row was neither Vinyl nor CD (#93)
- Show official vinyl of any size (7", 10", 12"…) on an artist's page without "Show all releases": a 7" or a split was hidden unless Discogs happened to tag it "EP"; promos, test and unofficial pressings, CD singles and cassettes stay hidden
- Keep a 7" and an LP with the same title as separate entries on an artist's page, where one of them could be missing even with "Show all releases"
- Fill in the `resolved` and `integrity` fields that 70 entries of `backend/package-lock.json` were missing, so tools that download packages from the lockfile alone (such as offline installs and the Nix package) can fetch every dependency; no versions change
- Stop browsing an album's versions from running into the Discogs rate limit ("Discogs is throttling us"): release details are now kept in memory for an hour, so a release looked at again, for example when going back from its page to the versions list, costs no Discogs request
- Say why Discogs can't be connected when the server has no `ENCRYPTION_KEY`: Settings now always lists Discogs and, without the key, tells members to ask an administrator and administrators to set `ENCRYPTION_KEY` (with a link to the docs); the Wantlist page says the same instead of sending you to Settings, and its links open Settings → Discogs directly
- Ask for a reconnect, instead of reporting a failed check, when a stored Discogs token can't be decrypted (a lost or changed `ENCRYPTION_KEY`): the sync, check and price-check paths now flag the connection like a revoked token, so the user sees Reconnect and the nightly check stops retrying
- Fix login and every other POST failing with `Not allowed by CORS` in production without `CORS_ORIGINS`: browsers send `Origin` on same-origin POSTs, so a request whose `Origin` names the host it was sent to is now accepted (other origins still need `CORS_ORIGINS`); document `CORS_ORIGINS` in the README, `.env.example` and `docker-compose.yml`, and correct `FRONTEND_URL`, which is only used for SSO redirects
- Changing your password now signs out every other session instead of leaving a token valid for the rest of its 15 days
- Stop a manual album's cover from being set to any already-stored file's path a client supplies directly, which could later be deleted by clearing or replacing it; the Spotify import preview no longer pre-downloads its cover for the same reason
- Reject a non-integer `discogsId` when adding an album instead of letting it reach the database query
- Validate every Discogs id parameter (release, artist, label, master, and a discogsId-type reference lookup) as a positive integer before it reaches `api.discogs.com`
- Run the same bcrypt work for a login attempt on an unknown account as on a known one, and reject a non-string identifier or password, instead of a 500 or a timing difference telling an attacker which accounts exist
- Stop echoing the new account's own password hash back in the signup response, and check the username for a conflict too, not just the email
- Enforce unique usernames at the database level, renaming an existing duplicate first if one is found
- Reject an encrypted Discogs token whose AES-GCM authentication tag is not the full 16 bytes
- Keep a " - " in the master title on the versions page instead of cutting it at the first one
- Split search result titles at the first " - " so an album title containing one is no longer shown as part of the artist
- Show "Unknown" for a missing commit or date instead of the time the backend started, give pull request and manual image builds a commit date, and drop the channel badge when the image tag is pinned to a release such as `1.16.2`
- Validate and protect the admin user routes: creating a user no longer always makes an administrator and checks the username, email and a 6-character password; editing checks the same and refuses a username or email another user has; you cannot delete your own account, and the last administrator cannot be demoted; reading a user no longer returns the password hash or the encrypted Discogs token
- Lint the backend with ESLint, with `npm run lint` and a lint step in the CI workflow. `no-explicit-any` is reported as a warning for now (45 existing uses)
- Add root npm scripts `lint`, `test`, `build`, `check` (all of them, as CI runs them) and `install:all`
- Report a copy Discogs moved to another release as merged even when another copy of the old release is still in your Discogs collection, so the moved copy is no longer shown as new and the missing one is
- Forget the stored Discogs instance id when an album is rematched to another release, so the next Discogs check does not offer to undo the rematch
- Make merged rows in the Discogs check opt-in: they start unticked and "Apply all" leaves them out, because a merge can combine different editions
- Save the link between a record and its Discogs collection entry during the check (only when one record and one Discogs entry have the release), so a later merge is recognised even when it changes the year; applying uses the same rule instead of linking the earliest of several copies
- Flag records the Discogs check can relate but not match, as a possible move, a possible duplicate or a shared release, with links to both releases; nothing is changed, the new release of a possible move is added only when ticked by hand, and flags count in the "changes waiting" notice
- Rematch only the chosen record instead of rewriting the shared album entry: other records (yours or another user's) keep their release, rematching to a release Musivault already knows no longer fails with "already in your collection", and a custom cover is deleted only after the rematch is saved
- Let a new release that a merged record is still on be ticked only together with that merge, so it is no longer ticked by default and then skipped as already in your collection; the "Merged on Discogs" text no longer says the old release is gone from your collection
- Add `CONTRIBUTING.md` (branches, `develop` as the pull request base, commits, `npm run check`, changelog, translations) and point the README and the pull request template to it
- Add Dependabot with a single monthly pull request against `develop` for the npm packages (root, frontend, backend), the GitHub Actions and both Dockerfiles
- Resolve the backend ESLint errors (unused imports, parameters and catch bindings, one `let` that is never reassigned) so `npm run lint` passes
- Accept localhost, 127.0.0.1 and LAN origins on any port in development, so the Vite network URL and a second Vite port no longer fail with `Not allowed by CORS` (production and an explicit `CORS_ORIGINS` are unchanged)
- Accept a manual value when editing a Discogs album, so a record Discogs has no price for can count in the totals and the value history
- Show the value field when editing a Discogs album, and label a hand-entered value as manual on the album page
- Show the Discogs price next to a manual value on the album page, so a value that has gone stale can be spotted
- Optional `DISCOGS_PRICE_FALLBACK` switch: when Discogs price suggestions are unavailable (for example without seller settings), use the cheapest current marketplace listing as a USD market-floor estimate for every condition grade
- Import an album from a Spotify link into the manual-add form, prefilling title, artist, year, tracklist and cover for review before saving (requires optional `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`)
- Open the edit form right after adding a Discogs album (release page, master version or barcode) only when custom fields are configured, so they can be filled in immediately; otherwise show the album detail view
- Refresh the collection when opening Stats or Collection, so prices synced in the background are reflected in the total value and priced-record count instead of waiting for a tab switch
- Do not mark a Discogs album as locally modified (and show "Restore Discogs data") when only custom fields were saved: the Discogs "none" catalog-number placeholder and whitespace-only differences now compare equal to the empty values shown by the edit form
- Fetch a newly followed or un-excluded style right away, debounced and through the same rate-limited MusicBrainz queue as the weekly task
- Follow styles that are not in your collection, with suggested styles when there is nothing to base Discover on yet
- Fetch upcoming releases with one MusicBrainz search per wanted style, so the refresh no longer fails past MusicBrainz's 500-result limit
- Space the Portfolio Evolution chart by time instead of by position, so quiet and busy periods no longer look alike
- Rebuild the collection value history after a Discogs apply that only adds or relinks records, so the Portfolio Evolution chart no longer stays hidden behind a single point
- Update the backend, frontend and root dependencies with `npm audit fix` (lockfiles only, no version range changed): `npm audit` goes from 24 findings to none in the backend, from 23 to one moderate in the frontend (`i18next` needs a major bump) and from 5 to none at the root
- Add tests that run the real Express, multer and express-rate-limit stack over HTTP: cover and CSV uploads (type, size, field name, memory against disk) and the login rate limit (the 101st attempt, shared by login and signup, never applied to `/verify` or `/config`)
- Keep the Discogs key and secret out of the logs when a Discogs request fails: axios 1.21 puts the raw request, with the credentials in its URL, on the error, and the logger printed it. Axios errors are now logged as status, method, a URL with credentials redacted and a short response body
- Store an uploaded cover under the extension for its validated image type, not the uploaded file's own name, so it is served back with the content type that was checked
- Refuse to download a cover from a URL that resolves to a loopback, link-local or private address, and stop following redirects when fetching one
- Look a new album up on Discogs before creating the shared record for it, instead of creating it straight from the add request, so one user's add can no longer set its title, tracklist or cover for everyone who later owns that release
- Give a manually added album an owner: matching and editing one by title and artist is now scoped to the user who added it, instead of across every user with a same-titled manual album. A migration splits an existing manual album still shared this way, keeping the earliest owner on the original
- Clear the local password when a local account is linked to an OIDC identity by email, so it can no longer be logged into with a password set before the link

---

## [1.16.2] - 2026-11-17

### Changed
- Show every version of the current minor in the What's New modal, instead of only its latest patch, so upgrading to 1.16.2 still shows what 1.16.0 and 1.16.1 brought

---

## [1.16.1] - 2026-11-17

### Changed
- Enable wide screen mode by default for new accounts

### Fixed
- Run the background migrations one after the other, so two runs of the album backfill no longer fail with a Mongoose `VersionError`
- Reuse a single album document per album id in the backfill, so two collection items pointing to the same album no longer race on its version

---

## [1.16.0] - 2026-11-17

### Added
- Connect a Discogs account in Settings, using the server's token (admins) or a personal one stored encrypted with the new optional `ENCRYPTION_KEY`
- Check your Discogs collection against Musivault in a read-only report (new on Discogs, merged on Discogs, only in Musivault)
- Apply the Discogs check: add new records, relink merged ones, take dates from Discogs, and remember each record's Discogs entry to detect merges exactly
- Stop a long apply at any time, and show every row of a section to untick it
- Show how many Discogs changes are waiting as a badge in the navbar and a dismissible notice in Settings
- Check the connected Discogs collections every week with a new Task Center task
- Refresh a single album from Discogs in the record detail view, keeping the copy's own data
- Edit the details of a Discogs album on your own copy (title, artist, year, format, label, genres, styles, tracklist, custom fields and cover), with a discreet icon when the data was changed locally and a restore action that brings the Discogs data back
- Keep a local copy of every Discogs cover when an album is added, imported, rematched or refreshed, and backfill older covers with `npm run localize-covers`
- Search the collection with several incomplete words across title, artist, tracklist, genres, styles, labels and year, in the album, track and label views, with OR between alternatives
- Pick album genres and styles from the official Discogs lists instead of typing them, showing every style and narrowing it to the selected genres, while keeping old or imported values removable
- Show the broad Discogs genre next to the styles in the album detail and public views, and edit both separately
- Filter the collection by the broad Discogs genres, kept separate from the finer styles
- Choose the columns shown in the collection table, including custom fields
- Set the table width of short-text custom fields, so a long value no longer stretches the collection table
- Fill in your custom fields when adding or editing a manual album
- Enter label, genres, value and tracklist when adding a manual album, edit it later, and add or change its cover
- Include label, genres, value, tracklist and custom fields in the CSV export/import, restore manual albums on import, and skip custom fields that do not exist on the target instance
- Identify custom fields by a hidden uuid in CSV export/import, so their values still import after a field is renamed
- Carry locally uploaded album covers in the CSV export as base64 and restore them on import
- Put the time in the exported CSV file name, so several exports in one day stay separate
- Sort artists ignoring a leading article, opt-in by default
- Allow disabling public signup
- Add the Italian translation
- Fall back to AllRatesToday when open.er-api.com is unreachable during the daily exchange-rate refresh
- Set up Vitest for the backend with `npm test` and `npm run test:run`, covering `compareCollections`, the token encryption, the Discogs account settings and check report, the apply matching order, relinking and date handling, and the Overpass fallback
- Run lint, tests and type-check/build for frontend and backend on pull requests
- Add issue forms for bugs and feature requests, and a pull request template

### Fixed
- Show and save custom field values when editing a Discogs album, instead of silently dropping them
- Keep custom field values in API responses for locally edited items, where a Mongoose Map was serialized as an empty object
- Make the album detail page read-only, with custom fields and condition grades editable only from the Edit form
- Refresh the collection after adding an album, after deleting an item from the detail page, when returning to the tab and after a CSV import
- Narrow the format column to 5 rem and truncate long format names
- Make the wide screen mode switch mean what it says, so turning it on fills the viewport
- Do not request concerts when `TICKETMASTER_API_KEY` is not set
- Say the map service is temporarily unavailable when record shops cannot load
- Fall back to other Overpass servers when the main one is down, with an optional `OVERPASS_URL` override
- Authenticate the album data backfill with the Discogs key and secret and record it as failed, not successful, when Discogs rejects the credentials
- Wait and retry when Discogs throttles a call while applying a check, instead of failing the record
- Say the server cannot be reached on login and signup instead of "Invalid credentials" when it is down
- Strip the "(n)" suffix from every artist of multi-artist releases
- Give imported albums the same labels, tracklist, styles, format details and price as albums added from search
- Keep " - " in titles from the release endpoint
- Resolve the frontend ESLint errors so `npm run lint` passes

---

## [1.15.1] - 2026-10-02

### Fixed
- fix(whats-new): resolve version tracking stuck at 1.14 and sanitize semver comparisons

---

## [1.15.0] - 2026-10-02

### Added
- refactor(frontend): relocate misplaced components and drop dead code
- refactor(frontend): move shared types and runtime logic out of components
- refactor(frontend): drop dead AddAlbumVersionModal and rename TracksView
- refactor(backend): move oidc, version and health endpoints into routes/
- add centralized API client and drop VITE_API_URL
- refactor(frontend): route system, public and auth calls through the API layer
- refactor(frontend): serve preferences from a single cached API module
- refactor(frontend): route collection and custom fields through the API layer
- refactor(frontend): route discogs, users and admin through the API layer
- chore(backend): replace unused winston with pino for startup logging
- Refactor: backend logging to use centralized logger in pino and adding LOG_INFO as environment variable
- feat: add timezone configuration for log timestamps in environment files and Docker configurations
- feat: add CSV export functionality for user collections and update import settings
- feat: implement collapsible password change form in profile settings
- make the search bar resilient and restore searches from the URL
- unify the back button and stop losing the page on a Discogs 429
- compact public-collections grid and personalized upcoming releases via MusicBrainz. A weekly task caches Album/EP release-groups matched to collection styles, browsable on a dedicated tabbed page with search, style filter and saved genre preferences.
- add refreshUpcomingReleases task with localization support
- implement release grouping by week and enhance upcoming releases display
- add label info retrieval and link to official websites
- add label filtering and sorting to collection views
- feat: add record shop discovery feature with geolocation support
- add nearby concerts via the Ticketmaster Discovery API
- docs(discover): document TICKETMASTER_API_KEY and drop the unused IPAPI key
- show the full bill on concert cards and add an event detail modal
- feat: add wait-on dependency and update dev script for improved backend startup
- chore(frontend): upgrade to Tailwind CSS 4 and daisyUI 5
- add the abyss and caramellatte themes
- update icons and add maskable icon support
- merge: bring the daisyUI 5 and Tailwind 4 upgrade into develop
- perf(backend): index collection items and fold the public users N+1 into one aggregation
- lead public collections with the community's latest additions
- rebuild the page around distributions instead of category counts
- add a labels view and fold the toolbar into one row
- drop the mode selector for a single field that recognises what is typed
- docs(screenshots): refresh every screenshot with reproducible capture tooling
- docs(readme): group features by theme and lighten the page
- show the date added on community covers
- refactor(search): drop the tips block and move manual add beside the field
- refactor(icons): share the Spotify and Discogs marks in one component
- open a detail modal on radar releases
- refactor(discover): move ConcertModal into the modal folder
- store the collection value history
- refactor(stats): type the value snapshot helpers
- refactor(ui): let the theme decide radius, elevation and borders
- share one grouped list between tracks and labels
- show a release value before adding it
- fetch full version lists and split artist views

### Changed
- refactor: reorganize shared UI components and extract condition constants
- refactor: rename stripArtistSuffix to stripDiscogsSuffix

### Fixed
- use theme tokens instead of hardcoded grays
- back off failed tasks instead of retrying them every minute
- check isCancel before isAxiosError so axios's over-broad Cancel guard doesn't narrow the error to never
- improve error handling for API errors
- fix: update menu item classes for consistency across components
- stop the session rate limiter from locking users out
- correct the mobile dock active state and label wrapping
- replace the dead text-md class with text-base
- remove the load flash and give the theme list one source
- show the recharts focus ring on keyboard focus only
- keep the columns on one grid across every row
- fix: remove catno column from labels list
- fix: close the view-mode dropdown after picking a mode
- fix: Fix the tiny icon of Spotify/Discogs button
- let album values follow the theme instead of always rendering yellow
- match the collection's variant badge colour
- give each MusivaultMark its own gradient id
- dedupe artist albums by title
- build artist albums from the artist endpoint

---

## [1.14.0] - 2026-07-31

### Added
- feat: increase cover image upload limit to 5MB and add Multer error handling for manual album uploads
- feat: add PWA manifest and apple-touch-icon configuration for mobile web support
- feat: Add the possibility to create custom fields by user (Thanks to @EnjoyJazz for his first contribution)
- feat: enhance AlbumDetailPage with format and condition features
- feat: enhance sorting functionality with SortIcon component and update getSortIcon logic

### Changed
- refactor: update mongoose Document interfaces to include explicit ObjectId type parameters
- refactor: enhance custom fields UX with manual save button and top grid alignment

---

## [1.13.0] - 2026-06-06

### Added
- feat: display latest user album additions on the Discover page and add backend API endpoint to retrieve them.
- ui: implement horizontal scrolling layout for latest albums on mobile devices
- feat: increase client_max_body_size to 10m in nginx configuration to support larger file uploads
- ui: responsive layout adjustments for album cover upload and updated French translation label
- feat: separate username and display name logic and sync display name on OIDC login

### Changed
- refactor: update format badge styling and redesign PublicAlbumModal layout

---

## [1.12.0] - 2026-05-02

### Added
- feat: add price tracking feature and automate version badge updates in README scripts
- feat: implement background task runner with SSE progress streaming and admin task logging UI

### Changed
- Documentation: docs: add setup instructions for Discogs price tracking feature to README

---

## [1.11.1] - 2026-04-11

### Added
- docs(changelog): expand on discogs currency setup

### Fixed
- render markdown in WhatsNewModal, handle dynamic headers, and clarify Discogs admin setup

---

## [1.11.0] - 2026-04-11

### **BREAKING CHANGE: Discogs Setup Required (Admin Only)**

*Note: This setup is only required for the Musivault Administrator. Regular users do not need to take any action.*

To use the new **price synchronization** features, the Musivault administrator must complete the following setup:

**Step 1 — Enroll as a Discogs seller:**
[https://www.discogs.com/settings/seller/](https://www.discogs.com/settings/seller/)

**Step 2 — Keep Discogs Currency as USD:**
In your Discogs Seller Settings, ensure your currency is set to **USD**. Do not change it there! You will configure your local display currency directly within Musivault's settings.

**Step 3 — Generate a Personal Access Token (PAT):**
Go to [https://www.discogs.com/settings/developers](https://www.discogs.com/settings/developers), click **"Generate new token"**, and add the token as `DISCOGS_PAT` in your `.env` or `docker-compose.yml`.

Once configured, you can fetch prices from the **Admin Task Center**.

### Added
- feat: implement collection value estimation and synchronization using Discogs marketplace data
- feat: add functionality to sync individual collection item prices from Discogs marketplace data
- feat: implement automatic migration runner and replace background migration toggle with price cache TTL configuration
- feat: add StatsPage with collection valuation charts and integrate into navigation
- feat: streamline stats layout and move value sync to chart header
- feat: reuse versions picker and refresh format details with price sync
- feat: Remove manual format edits from album details page
- feat: Add format verification warnings for mismatched releases
- feat: Add collection issue and view toggles to filter bar
- feat: improve collection navigation back behavior on mobile
- feat: add dismissible format mismatch alerts with undo support
- feat: Add new Tasks section in Admin to run task on demand
- feat: update refresh-prices task to calculate next execution time based on auto-sync schedule
- feat: implement user currency preferences and refactor preferences and admin logic into dedicated controllers and routes
- feat: add "View Collection" text to translations and update DiscoverPage layout for better user experience

### Changed
- refactor: Organize and clarify .env.example with new Docker and backend configuration variables and improved comments.
- refactor: translate price sync messages
- perf: optimize collection page filtering and derived stats
- refactor: reorganize navigation menu, remove redundant mobile stats button, and implement request abortion for collection price synchronization

### Fixed
- fix: update currency formatting to display two decimal places and clarify cumulative time series calculation in stats page
- fix: remove unused getValue function from useCurrency in StatsPage

---

## [1.10.0] - 2026-03-20

### Added
- Remove 'Random Picker' feature from README
- Update Condition Grading feature note in README
- feat: Introduce a dedicated layout for shared collection pages, enabling dynamic rendering based on user authentication, and expose MongoDB port in the dev environment.
- feat: Add direct format selection buttons on release page with confirmation modal and styling.
- feat: Add manual album creation translations and update search mode labels across all supported languages.
- style: Apply dynamic styling and border to album format and description badges.
- feat: Make album tracklist collapsible, simplify "Add to collection" text, add modal blur styling, and remove About page footer.
- feat: Add a loading placeholder with a music icon and a fade-in effect for album cover images in the collection grid view.
- style: Improve tracklist summary icon size, color, and alignment on the album detail page.
- feat: Add album search/filter functionality to the ArtistAlbumsPage.
- feat: Redesign format selection buttons with hover effects and images, add a new informational alert, and improve confirmation modal layout.
- feat: add 'black' color definition to color utility.
- feat: Redesign artist album display from a grid of cards to a list-like layout with enhanced styling and hover effects.
- feat: Trigger Docker builds and GitHub releases on version tags, extracting release notes from the changelog.
- feat: Add new changelog section types and streamline public changelog generation using a template.

### Changed
- refactor: group master versions by common attributes for improved display and import Plus icon.
- perf: Add lazy loading to image elements in collection views and album cards.

### Fixed
- fix: Improve text wrapping and layout for format details within buttons and modal content, and refactor modal styling.

---

## [1.9.0] - 2026-01-17

### Added
- feat: Add develop branch triggers, prerelease version detection, refined Docker image tagging, and build summary.
- feat: Allow dynamic image tagging for backend and frontend services in docker-compose.
- feat: Display application release channel in the footer by exposing it via the version API.
- feat: display release channel alongside version number in settings page
- feat: Add wide screen mode user preference with UI toggle and backend support to adjust content width.
- ci: Remove linux/arm64 from default Docker build platforms.
- feat: add internationalization (i18n) support with initial DE, EN, and FR translations and instructions.
- feat: introduce multi-language support and add a language selector in settings
- feat: implement internationalization across various frontend pages and components by replacing hardcoded strings with translation keys and updating locale files.
- feat: Add user language preference setting and persistence across frontend and backend.
- feat: Add authentication check and redirection to PublicLayout, displaying a loading spinner during verification.
- style: Enhance UI with Lucide icons for navigation and 'Made with' text, and streamline locale strings.
- feat: Implement user profile management including display name and email, and refactor settings page with tabbed navigation.
- feat: Add condition grading for collection items including user preferences and dedicated UI.
- feat: add support for importing media and sleeve conditions and update the CSV template
- feat: Add Discogs lookup by ID and catalog number with new UI and API endpoint.
- feat: Implement manual album creation with cover upload, persistent storage, and a centralized image URL utility.
- feat: Refactor database migration and cleanup scripts for modularity and integrate them into the server.
- feat: Implement secure entrypoint for permission management and switch backend volumes to bind mounts.
- shareId` and apply minor UI adjustments.
- feat: Improve mobile search UI by replacing tabs with a dropdown and using shorter input placeholders, with corresponding localization updates.
- feat: Allow customization of OIDC login/signup button text by dynamically displaying the provider name from environment variables.
- feat: update README with new features, OIDC environment variables, and refined setup instructions.

### Changed
- refactor: Centralize Discogs API logic, types, and utilities into dedicated files, consolidate search endpoints, and update frontend usage.
- refactor: replace inline SVG icons with lucide-react components across various UI elements.
- refactor: split settings components, refactor authentication, middleware, file structure and convention name
- refactor: Update type import paths and add Vite build chunking configuration.
- refactor: Replace VersionsPage with MasterPage for the master route.
- refactor: Add non-null assertion for album discogsId in migration script.
- refactor: simplify log directory path resolution and reuse Album model in migration script.
- refactor: update 'or' divider translation key to `common.or` in login and signup pages

### Fixed
- fix: resolve login redirection and headers already sent error

---


## [1.8.0] - 2025-12-31

### Added
- OIDC/SSO single sign-on support
- Unified search for albums and artists with side-by-side results
- "What's New" modal showing release notes on version updates
- Success modal after adding album with "View Album" / "Continue Searching" options
- Format details display on album detail page (vinyl color, LP, Album, Limited Edition)
- Migration script for backfilling format details from Discogs
- Dynamic greeting on home page based on time of day
- Artist name cleanup script to remove Discogs numbering suffixes
- Collection data centralized via React Context
- Exclude digital-only releases/versions, add cassette and country filtering
- Remove digital format options from collection
- Enhanced album detail display with badges
- Back button to the public collection header
- Track artist data to models, Discogs import, and UI display
- Collection search by track name
- Toggleable 'Tracks' view in collection alongside 'Albums' view with track aggregation

### Changed
- Admin dashboard: "Last Login" replaced with "Last Added" (album)
- Album detail page: Record Label moved below artist name
- Album detail page: Genres and Format Details displayed side by side
- Removed landing page, defaulting to login route
- Persist collection layout and artist album sort preferences
- Auto-focus search bar and improved responsive styling
- Replace static home link with dynamic back navigation
- Improved public collection header layout with flexbox

### Fixed
- Scroll to top when navigating to album detail page
- Placeholder image path for Freshly Added section (now uses SVG)
- VERSION file served correctly by Vite dev server

---


## [1.7.2] - 2025-12-21

### Added
- feat: add album tracklist and label fields, including migration script and UI support
- feat: Introduce Discover page and API to list users with public collections.

### Fixed
- fix: add Discover page placeholder, consolidate migration scripts

---

## [1.7.1] - 2025-12-21

### Added
- feat: add album tracklist and label fields, including migration script and UI support
- feat: Introduce Discover page and API to list users with public collections.

### Fixed
- fix: add Discover page placeholder, consolidate migration scripts

---

## [1.7.0] - 2025-12-20

### Added
- Support for Release ID and Catalog Number in CSV imports
- Direct Discogs lookup via `fetchByReleaseId()`
- Catalog number search via `searchByCatalogNumber()`
- Auto-detect format (Vinyl/CD) from Discogs data

### Changed
- Updated CSV template and UI for new import options

---


## [1.6.2] - 2025-12-19

### Fixed
- Make backend proxy host configurable for different deployment environments

---

## [1.6.1] - 2025-12-12

### Fixed
- Implement Discogs API rate limit error handling on frontend and backend
- Improve barcode search error responses

---

## [1.6.0] - 2025-12-12

### Added
- Barcode scanning functionality to search and add releases to collection

---

## [1.5.5] - 2025-12-12

### Added
- Enhanced admin page with user search
- Updated admin statistics
- Public collection link copying functionality
- Project screenshots and icon
- Updated README documentation

---

## [1.5.4] - 2025-12-12

### Changed
- Update Docker publish workflow triggers (release, PR, manual dispatch)
- Update Browserlist-db package in frontend

---

## [1.5.3] - 2025-12-12

### Added
- Style statistics to collection overview

### Changed
- Refactored stats display layout

---

## [1.5.2] - 2025-12-11

### Fixed
- Duplicate key error handling for rematch
- Rate limit error handling for rematch

### Added
- Discogs API rate limit handling
- Optimized frontend search in rematch modal
- Backend dev script

---

## [1.5.0] - 2025-12-11

### Added
- Style filter for collection
- Session persistence
- DRY collection refactoring

---

## [1.4.0] - 2025-12-11

### Added
- Rematch feature to re-match albums with different Discogs releases
- Robust rematch search with Vitest tests (9 test cases)
- Test:run and test scripts to package.json

### Fixed
- Unsafe master fallback in RematchModal (prevents 404 errors)

### Changed
- Reorganized album detail page buttons for better UX
- Configured Vitest with jsdom environment

---

## [1.3.0] - 2025-12-10

### Added
- Share collection with other users (public collections)
- Last login tracking for users
- Admin ability to change user passwords

### Fixed
- Mobile: Filters (Format, Decade, Added) now display vertically
- Mobile: Reset password design improvements
- Mobile: Easier album version selection

### Changed
- Ability to change format in album detail view

---

## [1.2.0] - 2025-12-09

### Added
- Progress bar for CSV import
- Manual trigger for CI workflow
- Dockerignore optimization

### Fixed
- Timeout issue on large imports

---

## [1.1.1] - 2025-12-08

### Fixed
- User permission issue with logs file
- Docker-compose.dev.yml for local environment testing
- Created logs folder with proper access permissions

---

## [1.1.0] - 2025-12-08

### Added
- CSV import matching rules for accurate Discogs album matching
- Import log files saved locally and downloadable
- Volume mount for backend Docker logs

### Fixed
- Footer display on mobile
- Modal behavior when clicking on an album

---

## [1.0.0] - 2025-12-08

### Added
- Initial release of Musivault
- Music collection management
- Discogs API integration
- User authentication and authorization
- Admin dashboard
- CSV import functionality
- PWA support with offline capabilities
- Docker deployment with GitHub Container Registry
- Theme customization (dark/light modes)
- Album search and browsing
- Collection statistics and filtering

---

[Unreleased]: https://github.com/Jeanball/Musivault/compare/v1.16.2...HEAD
[1.16.2]: https://github.com/Jeanball/Musivault/compare/v1.16.1...v1.16.2
[1.16.1]: https://github.com/Jeanball/Musivault/compare/v1.16.0...v1.16.1
[1.16.0]: https://github.com/Jeanball/Musivault/compare/v1.15.1...v1.16.0
[1.15.1]: https://github.com/Jeanball/Musivault/compare/v1.15.0...v1.15.1
[1.15.0]: https://github.com/Jeanball/Musivault/compare/v1.14.0...v1.15.0
[1.14.0]: https://github.com/Jeanball/Musivault/compare/v1.13.0...v1.14.0
[1.13.0]: https://github.com/Jeanball/Musivault/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/Jeanball/Musivault/compare/v1.11.1...v1.12.0
[1.11.1]: https://github.com/Jeanball/Musivault/compare/v1.11.0...v1.11.1
[1.11.0]: https://github.com/Jeanball/Musivault/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/Jeanball/Musivault/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/Jeanball/Musivault/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/Jeanball/Musivault/compare/v1.7.2...v1.8.0
[1.7.2]: https://github.com/Jeanball/Musivault/compare/v1.7.1...v1.7.2
[1.7.1]: https://github.com/Jeanball/Musivault/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/Jeanball/Musivault/compare/v1.6.2...v1.7.0
[1.6.2]: https://github.com/Jeanball/Musivault/compare/v1.6.1...v1.6.2
[1.6.1]: https://github.com/Jeanball/Musivault/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/Jeanball/Musivault/compare/v1.5.5...v1.6.0
[1.5.5]: https://github.com/Jeanball/Musivault/compare/v1.5.4...v1.5.5
[1.5.4]: https://github.com/Jeanball/Musivault/compare/v1.5.3...v1.5.4
[1.5.3]: https://github.com/Jeanball/Musivault/compare/v1.5.2...v1.5.3
[1.5.2]: https://github.com/Jeanball/Musivault/compare/v1.5.0...v1.5.2
[1.5.0]: https://github.com/Jeanball/Musivault/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/Jeanball/Musivault/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Jeanball/Musivault/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Jeanball/Musivault/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/Jeanball/Musivault/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Jeanball/Musivault/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Jeanball/Musivault/releases/tag/v1.0.0
