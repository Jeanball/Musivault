# User guide

How to use Musivault day to day. For installing and configuring a server see the
[README](../README.md#quick-start) and [configuration](configuration.md).

> **Keeping this page true.** A change that adds or changes something people see or do updates the matching section
> in the same pull request. Some features only appear when the server is set up for them; those say so.

Contents: [First steps](#first-steps) · [The collection](#the-collection) · [Adding records](#adding-records) ·
[A record's page](#a-records-page) · [Prices and value](#prices-and-value) · [The wantlist](#the-wantlist) ·
[Statistics](#statistics) · [Discover](#discover) · [Sharing your collection](#sharing-your-collection) ·
[Import and export](#import-and-export) · [Connecting Discogs](#connecting-discogs) · [Settings](#settings) ·
[Administration](#administration) · [Troubleshooting](#troubleshooting)

## First steps

1. **Create an account** on the signup page, or use the **single sign-on** button if your server offers it. If the
   page has no signup, the server's owner closed registration; ask them to add you.
2. The first administrator is created by the server's owner during setup.
3. After signing in you land on the home page: recently added records and a quick search.

**Navigation.** On a computer, the top menu has Search, Collection, Wantlist, Stats, Discover and your account. On a
phone, a bar at the bottom has Search, Discover, Collection, Stats and Account. **Collection** and **Wantlist** share
one entry there, with a switch at the top of both pages.

**Install it** on a phone or computer from your browser's menu ("Add to Home Screen" or "Install"). It then opens
like an app. Musivault also offers it: a bar near the top of the page (on a computer or phone, until you dismiss it or
install) and an **Install Web App** entry in Settings → About. Where the browser allows it, one button installs; otherwise
a dialog gives the steps for your device and browser (for example Share → Add to Home Screen on an iPhone). Browsers
only install from a secure address (HTTPS, or `localhost`), so over plain HTTP the bar still shows but there may be
nothing to install. It needs the server to be reachable; offline you only see a page saying so.

## The collection

Your collection is private unless you [share it](#sharing-your-collection).

- **Views:** switch between a cover grid and a table. The table lets you choose the columns, including your own
  [custom fields](#custom-fields).
- **Search:** type an artist, title, label, year, genre or style. Accents and capitals do not matter.
- **Filter and sort:** by format (vinyl, CD, cassette…), genre, style, decade, date added and more. Sorting by artist
  can ignore a leading "The", "A" or "An" (see [Settings](#settings)).
- **Several copies** of the same release are allowed; each is its own entry with its own condition and notes.

## Adding records

Use **Search** (top menu or bottom bar).

- **By Discogs:** search an artist, title, Discogs release id or **barcode** (the scanner button on a phone). Open an
  artist or an album to see all its pressings (one row each, with its catalogue number to tell look-alikes apart), then open **the exact pressing you own**: format, country, year and
  label differ between pressings, and the right one matters for price and for matching your Discogs collection.
  A pressing's release page shows its label and catalogue number, country, release date, genres, styles and the
  tracklist, with buttons to open it on Discogs or search for it on Spotify, so you can tell similar pressings apart.
  Add it from there: **Add to your collection** (pick the format)
  or **Add to wantlist**.
  Records you already have are marked as you search and browse: **In your collection** on a search result or a
  pressing that is one of your copies (matched by Discogs release), and a notice on the album's versions list and on
  a release page that links to your copies. A release page also disables the formats you already own, since a second
  copy in the same format is refused. "You own this album" and "You own another pressing" are guesses by artist and
  title when the record's Discogs master isn't known, so a retitled pressing can be missed. The master is stored
  when you add a record, and [Check now](#check-now) fills it in for records in your Discogs collection; with it,
  any pressing is found. Matches by title only count copies
  whose format fits (a 7" is not counted on the LP of the same title, and a promo or sampler is not credited to the retail album you own). An artist's page shows albums, EPs,
  compilations and official vinyl of any size (7", 10", 12"…). CD singles, cassettes, demos and promos are hidden
  until you tick **Show all releases**, except the ones you own.
- **From a Spotify link:** if your server has Spotify set up, paste an album link in the search box. The details fill
  the manual form so you can check them before saving.
- **Manually:** for a record Discogs does not have. Enter the details and a cover; it is stored as your own album.
- **From a CSV** exported from Discogs: see [Import and export](#import-and-export).

When you add a record you can set its **condition** (media and sleeve) if you turned condition grading on in
Settings.

## A record's page

Opening a record shows the cover, details, tracklist, labels and formats, with:

- **Condition and notes**, and your **custom fields**.
- **Edit locally:** correct a title, artist, year, label, genre, style, tracklist or cover on **your** copy only.
  Other users' copies are unchanged. A small icon marks edited records, and one click restores the Discogs data.
- **Refresh from Discogs:** update the details from Discogs. Your condition, notes, custom fields and price are kept.
- **Link to Discogs (manual albums):** search Discogs (by artist/title, catalogue number or Discogs id) and pick your exact pressing to convert a manually added album into a Discogs-synced one. When the weekly check finds a match, a banner appears right on the album page. Matching clears any hand-entered manual value so Discogs pricing and price history take over, while keeping your condition, custom fields and date added.
- **Price:** the value for the chosen condition, see below.
- **Format check:** if Discogs says the format differs from what you stored, the page tells you and lets you accept
  or ignore it.
- **Delete** the copy from your collection.

## Prices and value

Prices come from Discogs. What you see depends on how the server is set up:

- With a Discogs **seller token** on the server, each record shows a price **per condition**, converted to your
  currency (choose it in Settings).
- With the server's **price fallback** on, records without a suggestion show the cheapest current listing instead,
  which is an estimate and the same for every condition.
- With neither, prices are not shown.

Prices are refreshed in the background about once a week; the date of the last update is shown. You can also set a
**manual value** for a record. The [Stats](#statistics) page adds the total value and how it evolved.

**Price history.** Each time Musivault fetches a record's prices (when you add it, import it, refresh it, or in the
weekly refresh) it keeps them, and only when they changed. A record's page then draws a **Price history** chart for its
current condition, over 30 days, 90 days, a year or since added, with the change in amount and percent. A record just
added shows only a baseline price: the chart needs the next price refresh. Records with a **manual value** and
records you added by hand have no history, since they have no Discogs price. Records you own in the same pressing share
one history, and changing your condition for a record shows that condition's earlier prices too.

## The wantlist

The **Wantlist** is the list of records you are looking for. It sits next to the Collection (a menu item on a
computer, a switch at the top of the Collection page on a phone).

- **Copy yours from Discogs.** If you have [connected Discogs](#connecting-discogs), your wantlist is read by
  [**Check now**](#check-now) in Settings, together with your collection. The report lists the wants that are new on
  Discogs and the ones Discogs no longer lists, and you tick what to copy or remove. Without a connection the page
  shows a hint to connect first, with a link to Settings → Discogs.
- **Add from Musivault** (no Discogs connection needed). Search for a record. On its versions list, the **heart**
  beside a pressing adds it to your wantlist; its release page has an **Add to wantlist** button too. It is kept in
  Musivault only, marked **Musivault only**, and can be removed here or with the filled heart. If the next check finds
  it on your Discogs wantlist it becomes the Discogs one.
  Records that came from Discogs are removed on Discogs, then in Musivault by the next check.
- **Find and sort.** Search by artist, title, label or year. Sort by artist, title, year, format, label, date added or
  lowest price, in either direction. Filter by format, "has copies for sale", "Musivault only" and "hide records I own".
- **Copies for sale.** Each record links to its Discogs listings, and to all pressings of the album. Use
  **Check prices** to ask Discogs how many copies are for sale and the lowest asking price. It runs in the background,
  about one record per second, and shows the date of the check. The price is the lowest anywhere in the world, **without
  shipping**; open the listings to see the total for you. It works without a connected account.
- **In your collection.** A want that is already in your collection shows **In your collection** with the condition of
  each copy and a link. A want whose album you own in another pressing shows **another pressing**; this is a guess by
  artist and title. Nothing is removed automatically, because you may want a better copy or another pressing on purpose.
- **When you get a record you wanted.** Adding it to your collection, from its release page or by scanning its barcode,
  asks whether to remove it from your wantlist; keep it if you still want a better copy. A want copied from Discogs is
  removed on Discogs instead, and Musivault says so. Importing a file or applying a Discogs check doesn't ask.

## Statistics

**Stats** shows totals (records, artists, total value), what you added this week and month, records per artist,
by decade, by format and by style, how the value evolved over time, and your most valuable records.
**Value changes by record** ranks the records whose price moved most over 30 days, 90 days, a year or since added,
as a percent or an amount, gains or losses first. It shows how many of the records it tracks it could compare, because
a record needs prices from two different days; right after an update it says that baselines are recorded and changes
appear after the next price refresh. Records with a manual value or added by hand are not tracked.

## Discover

- **On your radar:** recent and upcoming releases in the styles you collect (from MusicBrainz).
- **Near you:** independent record shops around you (OpenStreetMap), and **concerts** by artists and in styles from your
  collection if the server has a Ticketmaster key. Set your location or let the page guess it, and choose a radius.
- **Community:** albums recently added by people who made their collection public.
- **Preferred genres** are deduced from your collection and can be edited right on the page. Releases and concerts
  both use them.

## Sharing your collection

In **Settings → Public collection**, switch it on to get a link, with an optional **password**. Anyone with the link
sees your collection (read-only). Public collections also appear in Discover → Community. Switch it off to make it
private again; the link stops working.

## Import and export

- **Import a Discogs CSV** (Settings → Import): export your collection from Discogs and drop the file in. Rows are
  matched by release id, then catalog number, then artist and title, and you get a log of every row. A CSV carries less detail than Discogs
  itself; **Refresh from Discogs** on a record fills in the rest.
  A row with a release id (as in a Discogs export) is exact. A row without one is a best guess, so put the **Format**
  (`Vinyl`, `CD`, `Cassette`, `7"`…) in the file: Musivault then prefers a release of that format. A promo, test
  pressing or unofficial release is never guessed from a title: it is matched by its release id or catalogue number,
  or when the Format says so (`Vinyl, Promo`), and a row that only such a pressing matches is reported as not found.
  With no format column it takes the best title match, and a release of another format can come back. An artist whose name
  only contains the one in the file (a tribute act) ranks below the exact one. A `Cassette` row is saved as a
  cassette, a `7"` or `LP` row as vinyl. Check the log, and use
  **Rematch** on a record that landed on the wrong pressing.
- **Export to CSV** (Settings → Export): your whole collection, covers included as base64 and custom field values. It
  is also a backup you can import again.

## Connecting Discogs

Optional, per user, in **Settings → Discogs**. It needs an encryption key on the server: without one the section says
so, and asks you to tell your administrator (an administrator is told what to set, see
[configuration → `ENCRYPTION_KEY`](configuration.md#encryption_key)). The Wantlist page says the same.

1. Switch on **Sync with Discogs**.
2. Either create a personal token on Discogs (Settings → Developers → "Generate new token") and paste it, or, if you
   are an administrator and the server has a token, use **the server's Discogs account**.
3. Musivault shows **Connected as your-name**. If Discogs later rejects the token (you regenerated or revoked it),
   Settings says **Needs reconnecting**.

### Check now

**Settings → Discogs → Check now** compares your Discogs collection and wantlist with Musivault and shows a report.
The check itself **adds, removes and changes no record**: they change only when you press **Refresh** or **Apply**.
The one thing it does on its own is keep the wants you already have up to date (their details) and link a want you
added only in Musivault to its Discogs entry when it finds it there. It also notes, out of sight, which Discogs
entry and which album (master) each of your records belongs to. It runs in the background (it reads your Discogs
collection and then your wantlist, a page of 100 at a time), so you can leave the page. Only one Discogs job
runs at a time on a server, because Discogs limits how fast it can be asked; a second one shows "Waiting for another
check to finish". The server also checks every connected user weekly, and pending changes appear in **Settings →
Notifications** with a **Review** button.

The report starts with a summary ("*N* releases on Discogs, *M* of them already in Musivault", the date of the last
check, and how many matched items have a different date added than on Discogs), then shows the sections below. A
section only appears when it has something to show; if nothing does, the report says Musivault and Discogs are in
sync.

| Section | What it means | What you can do |
|---|---|---|
| **New on Discogs** | In your Discogs collection but not in Musivault | Tick the rows and **Apply selected** (or **Apply all**) to add them. Each takes about 5 seconds, so a big list takes a while; it keeps running if you leave the page, and **Stop** ends it after the current record. A row can say *possible move, tick only if it is another copy* (a record of yours may have changed release) or *tick the merged record too to add this copy* |
| **Merged on Discogs** | A record of yours has moved, or may have moved, to another Discogs release. *Same Discogs entry* means Discogs itself moved it; *likely* means an entry there has the same artist, title, format and year | **Starts unticked.** Compare the new release with your copy first, then tick it and apply: the record points to the new release and keeps your condition, notes and custom fields |
| **New on your Discogs wantlist** | On your Discogs wantlist but not on your wantlist here | **Starts ticked.** Apply copies them from the list the check just read, which is quick. **Apply all** includes them |
| **No longer on your Discogs wantlist** | Copied from Discogs earlier, but Discogs no longer lists them. Wants you added only in Musivault are never listed | **Starts unticked**, because it deletes the want here. Tick the ones to remove and **Apply selected**. **Apply all** never removes them |
| **Updated on Discogs** | The release details (title, artist, year, genres, styles or labels) changed on Discogs. Covers and tracklists are not compared | **Refresh** one record or **Refresh all**. Your condition, notes, custom fields and price stay. A record marked *has your local edits* would lose them, and you are asked first |
| **Only in Musivault** | In Musivault but not in your Discogs collection (manual albums, or records you removed on Discogs) | Information only; nothing is removed |
| **Please check** | Records that look related to something on Discogs: a *possible move* (your record is on one release and another is new on Discogs), a *possible duplicate*, or a *shared release* (Discogs has several copies of one release, so it is not a duplicate) | Information only; compare both releases with your copy and decide |

Also on the report: **Use Discogs dates** sets the date added of the matched records to the date you added them on
Discogs and rebuilds the value history from those dates (you are asked to confirm). After an apply, a summary tells
you how many were added, relinked, skipped (they no longer applied) or failed, with a **Details** list.

A line under the summary says how many records are on your Discogs wantlist and how many wants are kept only in
Musivault. If the wantlist could not be read this time, the line says so and the collection result is still valid.
After an apply, the summary also says how many wants were added and removed.

Your token is stored encrypted, never sent back to the browser, and deleted when you disconnect.

## Settings

| Section | What you can do |
|---|---|
| Profile | Display name, username, email |
| Password | Change it (this signs out your other sessions) |
| Appearance | Theme (light, dark and more), language, wide-screen mode |
| Preferences | Language, preferred currency, wide-screen mode, ignore "The/A/An" when sorting by artist |
| Notifications | Centralizes pending Discogs sync changes (with a **Review** link to Settings → Discogs) and manually added albums found on Discogs (click one to open the album and rematch it, dismiss the suggestion, or stop checking that album) |
| Condition grading | Switch on media and sleeve condition for your records |
| Public collection | Make it public, copy the link, set a password |
| Custom fields | Add your own fields |
| Import and Export | CSV, see above |
| Discogs | Connect an account, check against Discogs |
| About | Version, release channel and build |

### Custom fields

Add fields such as purchase price, storage location or notes, as short or long text, and order them. Fill them in from
the record page or the manual add form, and show them as columns in the table view. Long values do not have to stretch
the table: short-text columns can be given a width.

## Administration

Administrators see **Administration** in the account menu.

- **Users:** add a user (username, email, password, administrator or not), edit one, make or remove an administrator,
  delete a user, copy their public link. You cannot demote or delete yourself.
- **Tasks:** the background jobs (refresh prices, check Discogs collections, check manual albums on Discogs, refresh exchange rates, refresh upcoming
  releases), when each last ran and runs next, a button to run it now with live progress, and the logs of past runs.
- **Statistics** about the server: users, albums, public collections.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| "Cannot reach the server" at login | The server refuses the address you use (CORS), or the backend is down. See [configuration → `CORS_ORIGINS`](configuration.md#cors_origins) and check `docker compose logs backend` |
| "Signed in, but your browser did not keep the session", or logged out right after login | The site is on plain HTTP: the login cookie is HTTPS-only on a normal installation, so the browser drops it. Use HTTPS (or `localhost`). If the page is already on HTTPS, check that cookies are allowed for the site |
| No prices | The server has no Discogs seller token and no price fallback |
| Settings → Discogs says sync isn't turned on | The server has no encryption key. See [configuration → `ENCRYPTION_KEY`](configuration.md#encryption_key) |
| No concerts | The server has no Ticketmaster key |
| A check or price run stopped | The server was restarted; progress is kept in memory. Run it again, saved results stay |
| Discogs actions are slow | Discogs allows 60 requests a minute for the whole server; big runs take minutes |
