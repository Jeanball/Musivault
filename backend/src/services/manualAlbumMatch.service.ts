import mongoose from 'mongoose';
import Album, { ILabel } from '../models/Album';
import CollectionItem, { IManualMatchCheck } from '../models/CollectionItem';
import Notification, { IManualMatchCandidate } from '../models/Notification';
import { DiscogsSearchResultExtended } from '../types/discogs.types';
import { logger } from '../config/logger.config';
import {
  artistEquals,
  artistMatches,
  calculateSimilarity,
  cleanAlbumTitle,
  discogsRequest,
  formatFits,
  hasCredentials,
  isNotRetailPressing,
  isUnaskedPressing,
  normalizeString,
  stripArtistSuffixes,
  withRateLimitRetry,
} from '../utils/discogs.utils';
import { upsertManualMatchNotification } from './notifications.service';

/** Minimum bidirectional word similarity on title for an artist+title match. */
const MIN_TITLE_SIMILARITY = 0.8;
/** Slightly looser title similarity when a catalog number already matched the release. */
const MIN_CATNO_TITLE_SIMILARITY = 0.7;
/** Minimum bidirectional word similarity on artist when not an exact normalized match. */
const MIN_ARTIST_SIMILARITY = 0.85;
/** Maximum year gap tolerated between a manual entry and a Discogs hit (pre-orders / pressings). */
const MAX_YEAR_GAP = 2;

const PHYSICAL_FORMAT_TAGS = new Set([
  'vinyl', 'cd', 'cassette', 'box set', 'all media', 'dvd', 'blu-ray',
  'sacd', 'minidisc', '8-track cartridge', 'shellac', 'flexi-disc', 'lathe cut', 'reel-to-reel',
]);

/** Inputs used to search Discogs for a manually added collection item. */
export interface ManualMatchTarget {
  artist: string;
  title: string;
  year?: string;
  format?: string;
  catno?: string;
  ignoredDiscogsIds?: number[];
}

/** Outcome of a `checkAllManualAlbums` batch run. */
export interface ManualAlbumCheckResult {
  checked: number;
  matched: number;
  skipped: number;
  failed: number;
  credentialsMissing?: boolean;
}

/**
 * Bidirectional word-overlap similarity between two strings (0..1).
 * Unlike one-sided `calculateSimilarity`, a short title such as "One" cannot score 1.0
 * against a long title like "One More Time Live In Paris".
 */
export function bidirectionalSimilarity(a: string, b: string): number {
  return Math.min(calculateSimilarity(a, b), calculateSimilarity(b, a));
}

function parseYear(value: string | number | undefined): number | null {
  if (value === undefined || value === null) return null;
  const match = /\b(19\d{2}|20\d{2})\b/.exec(String(value));
  return match ? Number(match[1]) : null;
}

function isDigitalOnly(formats: string[] | undefined): boolean {
  if (!formats?.length) return false;
  const lower = formats.map((f) => f.trim().toLowerCase());
  const hasFile = lower.includes('file');
  const hasPhysical = lower.some((f) => PHYSICAL_FORMAT_TAGS.has(f));
  return hasFile && !hasPhysical;
}

function isPhysicalFormat(format: string | undefined): boolean {
  if (!format) return false;
  const lower = format.trim().toLowerCase();
  return lower !== '' && lower !== 'file' && lower !== 'digital';
}

function yearCompatible(
  targetYear: string | undefined,
  hitYear: string | number | undefined,
  { exactCatno = false } = {}
): boolean {
  if (exactCatno) return true;
  const y1 = parseYear(targetYear);
  const y2 = parseYear(hitYear);
  if (y1 === null || y2 === null) return true;
  return Math.abs(y1 - y2) <= MAX_YEAR_GAP;
}

function extractResultArtist(title: string | undefined): string {
  if (!title) return '';
  const sep = title.indexOf(' - ');
  return sep === -1 ? '' : title.slice(0, sep).trim();
}

function cleanCatno(catno: string | undefined): string | undefined {
  const trimmed = (catno ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') return undefined;
  return trimmed;
}

/**
 * Pick the highest-confidence Discogs match for a manually added album from raw search hits.
 * Pure: performs no I/O. Applies strict artist, bidirectional title, year, format, and
 * ignored-id filters so unlisted niche albums do not trigger false-positive notifications.
 */
export function pickBestManualMatch(
  results: DiscogsSearchResultExtended[],
  target: ManualMatchTarget,
  discogsType: 'master' | 'release',
  matchReason: 'catno' | 'artist_title'
): IManualMatchCandidate | null {
  if (!results.length) return null;

  const ignored = new Set(target.ignoredDiscogsIds ?? []);
  const wantPhysical = isPhysicalFormat(target.format);
  const minTitleSim = matchReason === 'catno' ? MIN_CATNO_TITLE_SIMILARITY : MIN_TITLE_SIMILARITY;
  const targetCatno = cleanCatno(target.catno);
  const targetYear = parseYear(target.year);

  const scored: { result: DiscogsSearchResultExtended; score: number }[] = [];

  for (const result of results) {
    if (ignored.has(result.id) || (result.master_id && ignored.has(result.master_id))) {
      continue;
    }
    if (matchReason !== 'catno' && isUnaskedPressing(result.format, target.format)) {
      continue;
    }
    if (wantPhysical && isDigitalOnly(result.format)) {
      continue;
    }

    const resultArtist = extractResultArtist(result.title);
    const cleanedArtist = stripArtistSuffixes(resultArtist);
    const exactArtist = artistEquals(target.artist, resultArtist);
    const strongArtist = exactArtist
      || bidirectionalSimilarity(target.artist, cleanedArtist) >= MIN_ARTIST_SIMILARITY
      || (matchReason === 'catno' && artistMatches(target.artist, resultArtist));
    if (!strongArtist) continue;

    const cleanedTitle = cleanAlbumTitle(result.title || '');
    const titleSim = bidirectionalSimilarity(target.title, cleanedTitle);
    if (titleSim < minTitleSim) continue;

    const hitCatno = cleanCatno(result.catno);
    const exactCatno = Boolean(
      matchReason === 'catno'
      && targetCatno
      && hitCatno
      && normalizeString(targetCatno) === normalizeString(hitCatno)
    );
    if (!yearCompatible(target.year, result.year, { exactCatno })) continue;

    let score = titleSim * 50 + (exactArtist ? 30 : 20);
    const hitYear = parseYear(result.year);
    if (targetYear !== null && hitYear !== null) {
      if (targetYear === hitYear) score += 15;
      else if (Math.abs(targetYear - hitYear) === 1) score += 5;
    }
    if (formatFits(target.format, result.format) === true) {
      score += 25;
    }
    if (exactCatno) {
      score += 20;
    }
    if (isNotRetailPressing(result.format)) {
      score -= 10;
    }

    scored.push({ result, score });
  }

  if (!scored.length) return null;

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0].result;
  const bestArtist = stripArtistSuffixes(extractResultArtist(best.title) || target.artist);

  return {
    discogsType,
    discogsId: best.id,
    masterId: discogsType === 'master' ? best.id : (best.master_id || undefined),
    title: cleanAlbumTitle(best.title || ''),
    artist: bestArtist,
    year: best.year ? String(best.year) : undefined,
    thumb: best.thumb || best.cover_image || undefined,
    formats: best.format?.length ? best.format : undefined,
    catno: cleanCatno(best.catno),
    matchReason,
  };
}

async function searchDiscogsCatalog(
  params: Record<string, string | number | undefined>,
  context: string
): Promise<DiscogsSearchResultExtended[]> {
  const response = await withRateLimitRetry(
    () => discogsRequest<{ results?: DiscogsSearchResultExtended[] }>(
      '/database/search',
      { ...params, per_page: 20 },
      { applyRateLimit: true }
    ),
    { context }
  );
  return response.results ?? [];
}

/**
 * Search Discogs' global catalog for a manually added album using the server's API credentials.
 * Tries catalog number first (when present), then masters by artist+title, then orphan releases.
 * Returns null when no candidate meets the strict confidence criteria.
 */
export async function findDiscogsMatchForManualAlbum(
  target: ManualMatchTarget
): Promise<IManualMatchCandidate | null> {
  const catno = cleanCatno(target.catno);
  const label = `${target.artist} - ${target.title}`;

  if (catno) {
    const byCatno = await searchDiscogsCatalog(
      { catno, artist: target.artist, type: 'release' },
      `manual match catno (${label})`
    );
    const catnoMatch = pickBestManualMatch(byCatno, target, 'release', 'catno');
    if (catnoMatch) return catnoMatch;
  }

  const masters = await searchDiscogsCatalog(
    { artist: target.artist, release_title: target.title, type: 'master' },
    `manual match master (${label})`
  );
  const masterMatch = pickBestManualMatch(masters, target, 'master', 'artist_title');
  if (masterMatch) return masterMatch;

  // Brand-new or niche releases often exist only as orphan releases with no master yet.
  const releases = await searchDiscogsCatalog(
    { artist: target.artist, release_title: target.title, type: 'release' },
    `manual match release (${label})`
  );
  return pickBestManualMatch(releases, target, 'release', 'artist_title');
}

interface LeanManualAlbum {
  _id: mongoose.Types.ObjectId;
  title: string;
  artist: string;
  year?: string;
  labels?: Pick<ILabel, 'name' | 'catno'>[];
}

interface LeanManualItem {
  _id: mongoose.Types.ObjectId;
  user: mongoose.Types.ObjectId;
  album: mongoose.Types.ObjectId;
  format?: { name?: string };
  manualMatchCheck?: IManualMatchCheck;
}

function searchCacheKey(target: ManualMatchTarget): string {
  const ignored = [...(target.ignoredDiscogsIds ?? [])].sort((a, b) => a - b).join(',');
  return [
    normalizeString(target.artist),
    normalizeString(target.title),
    target.year ?? '',
    (target.format ?? '').toLowerCase(),
    normalizeString(cleanCatno(target.catno) ?? ''),
    ignored,
  ].join('|');
}

/**
 * Weekly check across every user's manually added albums (regardless of whether the user connected
 * a Discogs account), using the server's Discogs API credentials (`DISCOGS_KEY`/`DISCOGS_SECRET`).
 * Read-only on collection data: writes only `manualMatchCheck.lastCheckedAt` and unread
 * `manual_album_match` notifications when a high-confidence Discogs match is found.
 */
export async function checkAllManualAlbums(
  onProgress?: (current: number, total: number, label: string) => void
): Promise<ManualAlbumCheckResult> {
  if (!hasCredentials()) {
    logger.warn('[ManualAlbumCheck] Skipping: DISCOGS_KEY or DISCOGS_SECRET not configured');
    return { checked: 0, matched: 0, skipped: 0, failed: 0, credentialsMissing: true };
  }

  const manualAlbums = await Album.find({ isManual: true })
    .select('_id title artist year labels')
    .lean<LeanManualAlbum[]>();

  if (manualAlbums.length === 0) {
    return { checked: 0, matched: 0, skipped: 0, failed: 0 };
  }

  const albumById = new Map(manualAlbums.map((a) => [String(a._id), a]));
  const items = await CollectionItem.find({
    album: { $in: manualAlbums.map((a) => a._id) },
    'manualMatchCheck.disabled': { $ne: true },
  })
    .select('_id user album format.name manualMatchCheck')
    .lean<LeanManualItem[]>();

  if (items.length === 0) {
    return { checked: 0, matched: 0, skipped: 0, failed: 0 };
  }

  const activeNotifications = await Notification.find({
    type: 'manual_album_match',
    status: 'unread',
    itemId: { $in: items.map((i) => i._id) },
  })
    .select('itemId')
    .lean<{ itemId: mongoose.Types.ObjectId }[]>();
  const alreadyNotified = new Set(activeNotifications.map((n) => String(n.itemId)));

  const eligible = items.filter((item) => !alreadyNotified.has(String(item._id)));
  const skipped = items.length - eligible.length;

  const cache = new Map<string, IManualMatchCandidate | null>();
  let checked = 0;
  let matched = 0;
  let failed = 0;

  for (let i = 0; i < eligible.length; i++) {
    const item = eligible[i];
    const album = albumById.get(String(item.album));
    if (!album) continue;

    const label = `${album.artist} - ${album.title}`;
    onProgress?.(i + 1, eligible.length, label);

    const target: ManualMatchTarget = {
      artist: album.artist,
      title: album.title,
      year: album.year,
      format: item.format?.name,
      catno: album.labels?.[0]?.catno,
      ignoredDiscogsIds: item.manualMatchCheck?.ignoredDiscogsIds,
    };

    try {
      const key = searchCacheKey(target);
      let candidate: IManualMatchCandidate | null;
      if (cache.has(key)) {
        candidate = cache.get(key) ?? null;
      } else {
        candidate = await findDiscogsMatchForManualAlbum(target);
        cache.set(key, candidate);
      }

      await CollectionItem.updateOne(
        { _id: item._id },
        { $set: { 'manualMatchCheck.lastCheckedAt': new Date() } }
      );
      checked++;

      if (candidate) {
        await upsertManualMatchNotification({
          userId: item.user,
          itemId: item._id,
          payload: {
            albumTitle: album.title,
            albumArtist: album.artist,
            albumFormat: item.format?.name || '',
            candidate,
          },
        });
        matched++;
      }
    } catch (error: unknown) {
      logger.warn({ err: error, itemId: String(item._id), label }, '[ManualAlbumCheck] Failed to check manual album');
      failed++;
    }
  }

  logger.info({ checked, matched, skipped, failed }, '[ManualAlbumCheck] Completed');
  return { checked, matched, skipped, failed };
}
