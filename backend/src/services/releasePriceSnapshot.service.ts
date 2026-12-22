/**
 * Per-release price history and album value-change ranking.
 *
 * Snapshots are keyed by Discogs `discogsId` and kept sparse: if a release's
 * grade prices have not changed since its previous snapshot, no new document is
 * written. When building an item's timeline or computing a window delta, the
 * item's current `priceCache` observation (`updatedAt`) closes the curve so
 * unchanged releases still reflect their latest check without bloating MongoDB.
 */

import mongoose from 'mongoose';
import CollectionItem from '../models/CollectionItem';
import type { IAlbumOverrides, IPriceCache } from '../models/CollectionItem';
import type { IAlbum } from '../models/Album';
import ReleasePriceSnapshot from '../models/ReleasePriceSnapshot';
import type { IReleasePriceSnapshot } from '../models/ReleasePriceSnapshot';
import { toDayKey } from './valueSnapshot.service';
import { applyAlbumOverrides } from '../utils/albumOverrides.utils';
import { logger } from '../config/logger.config';

export type ValueChangePeriod = '30d' | '90d' | '1y' | 'all';

export const VALUE_CHANGE_PERIODS: readonly ValueChangePeriod[] = ['30d', '90d', '1y', 'all'];

const PERIOD_DAYS: Record<Exclude<ValueChangePeriod, 'all'>, number> = {
  '30d': 30,
  '90d': 90,
  '1y': 365,
};

const PRICE_GRADE_KEYS = [
  'mint',
  'nearMint',
  'veryGoodPlus',
  'veryGood',
  'goodPlus',
  'good',
  'fair',
  'poor',
] as const;

export interface ConditionPriceGrades {
  mint?: number | null;
  nearMint?: number | null;
  veryGoodPlus?: number | null;
  veryGood?: number | null;
  goodPlus?: number | null;
  good?: number | null;
  fair?: number | null;
  poor?: number | null;
  currency?: string;
}

export interface ReleasePricePoint {
  date: string;
  value: number;
}

export interface ValueMoverItem {
  itemId: string;
  albumId: string;
  discogsId: number;
  title: string;
  artist: string;
  coverImage: string;
  mediaCondition: string | null;
  startDate: string;
  endDate: string;
  startValue: number;
  currentValue: number;
  changeAmount: number;
  changePercent: number;
}

export interface ValueMoversResult {
  period: ValueChangePeriod;
  /** Discogs items eligible for tracking (no manual override) that have at least 1 price point. */
  trackedCount: number;
  /** Items with at least 2 distinct observation days in the selected window. */
  comparedCount: number;
  items: ValueMoverItem[];
}

export interface ItemPriceHistoryResult {
  eligible: boolean;
  condition: string;
  currency: string;
  points: ReleasePricePoint[];
}

export function parseValueChangePeriod(raw: unknown): ValueChangePeriod {
  if (typeof raw === 'string' && (VALUE_CHANGE_PERIODS as readonly string[]).includes(raw)) {
    return raw as ValueChangePeriod;
  }
  return 'all';
}

/**
 * Pick the price matching a condition grade, mirroring `getValueForItem` and
 * the frontend's `getPriceForCondition`.
 */
export function getPriceForCondition(
  prices: ConditionPriceGrades | null | undefined,
  mediaCondition?: string | null
): number {
  if (!prices) return 0;

  switch (mediaCondition) {
    case 'M': return prices.mint ?? prices.nearMint ?? 0;
    case 'NM': return prices.nearMint ?? prices.mint ?? 0;
    case 'VG+': return prices.veryGoodPlus ?? 0;
    case 'VG': return prices.veryGood ?? 0;
    case 'G+': return prices.goodPlus ?? 0;
    case 'G': return prices.good ?? 0;
    case 'F': return prices.fair ?? 0;
    case 'P': return prices.poor ?? 0;
    default: return prices.veryGoodPlus ?? prices.nearMint ?? 0;
  }
}

function normalizeGrade(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value * 100) / 100
    : null;
}

function hasAnyPrice(prices: ConditionPriceGrades | null | undefined): boolean {
  if (!prices) return false;
  return PRICE_GRADE_KEYS.some((key) => normalizeGrade(prices[key]) !== null);
}

function arePricesEqual(a: ConditionPriceGrades, b: ConditionPriceGrades): boolean {
  if ((a.currency || 'USD') !== (b.currency || 'USD')) {
    return false;
  }
  return PRICE_GRADE_KEYS.every((key) => normalizeGrade(a[key]) === normalizeGrade(b[key]));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function subtractDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setDate(copy.getDate() - days);
  return copy;
}

/**
 * Record a release price snapshot for a given day, unless its grade prices are
 * identical to the latest stored snapshot on or before that day.
 *
 * Best-effort: logs and returns `false` on error so price history writes can
 * never break adding, importing, or syncing a collection item.
 */
export async function recordReleasePriceSnapshot(
  discogsId: number | null | undefined,
  priceCache: (ConditionPriceGrades & { updatedAt?: Date | null }) | null | undefined,
  capturedAt?: Date
): Promise<boolean> {
  if (!discogsId || !priceCache || !hasAnyPrice(priceCache)) {
    return false;
  }

  try {
    const timestamp = capturedAt ?? (priceCache.updatedAt ? new Date(priceCache.updatedAt) : new Date());
    const safeTimestamp = Number.isNaN(timestamp.getTime()) ? new Date() : timestamp;
    const day = toDayKey(safeTimestamp);

    const latest = await ReleasePriceSnapshot.findOne({ discogsId, day: { $lte: day } })
      .sort({ day: -1 })
      .lean();

    if (latest && arePricesEqual(latest, priceCache)) {
      return false;
    }

    await ReleasePriceSnapshot.findOneAndUpdate(
      { discogsId, day },
      {
        $set: {
          capturedAt: safeTimestamp,
          currency: priceCache.currency || 'USD',
          mint: normalizeGrade(priceCache.mint),
          nearMint: normalizeGrade(priceCache.nearMint),
          veryGoodPlus: normalizeGrade(priceCache.veryGoodPlus),
          veryGood: normalizeGrade(priceCache.veryGood),
          goodPlus: normalizeGrade(priceCache.goodPlus),
          good: normalizeGrade(priceCache.good),
          fair: normalizeGrade(priceCache.fair),
          poor: normalizeGrade(priceCache.poor),
        },
      },
      { upsert: true }
    );

    return true;
  } catch (err) {
    logger.warn({ err, discogsId }, '[ReleasePriceSnapshot] Failed to record snapshot');
    return false;
  }
}

/**
 * Build a chronological series of `{ date, value }` points for an item at its
 * current media condition, appending the item's `priceCache` check day if it is
 * more recent than the last stored snapshot (because storage is sparse).
 */
export function buildItemPriceSeries(
  snapshots: ReadonlyArray<Pick<IReleasePriceSnapshot, 'day' | 'mint' | 'nearMint' | 'veryGoodPlus' | 'veryGood' | 'goodPlus' | 'good' | 'fair' | 'poor' | 'currency'>>,
  mediaCondition?: string | null,
  priceCache?: IPriceCache | null
): ReleasePricePoint[] {
  const points: ReleasePricePoint[] = [];

  for (const snap of snapshots) {
    const value = getPriceForCondition(snap, mediaCondition);
    if (value > 0) {
      points.push({ date: snap.day, value: round2(value) });
    }
  }

  if (priceCache) {
    const currentValue = getPriceForCondition(priceCache, mediaCondition);
    if (currentValue > 0 && priceCache.updatedAt) {
      const updatedDate = new Date(priceCache.updatedAt);
      if (!Number.isNaN(updatedDate.getTime())) {
        const cacheDay = toDayKey(updatedDate);
        const rounded = round2(currentValue);
        const last = points[points.length - 1];
        if (!last || cacheDay > last.date) {
          points.push({ date: cacheDay, value: rounded });
        } else if (cacheDay === last.date) {
          points[points.length - 1] = { date: cacheDay, value: rounded };
        }
      }
    }
  }

  return points;
}

/**
 * Pick the baseline point for a given window cutoff day:
 * - Prefer the latest point on or before `cutoffDay` (the price entering the window).
 * - Otherwise fall back to the earliest point after `cutoffDay`.
 */
export function pickBaselinePoint(
  points: readonly ReleasePricePoint[],
  cutoffDay: string
): ReleasePricePoint | null {
  if (points.length === 0) return null;

  let onOrBefore: ReleasePricePoint | null = null;
  for (const point of points) {
    if (point.date <= cutoffDay) {
      onOrBefore = point;
    } else {
      break;
    }
  }

  return onOrBefore ?? points[0];
}

interface PopulatedMoverSource {
  _id: mongoose.Types.ObjectId;
  album: (Pick<IAlbum, '_id' | 'discogsId' | 'isManual' | 'title' | 'artist' | 'cover_image' | 'thumb'>) | null;
  albumOverrides?: IAlbumOverrides | null;
  mediaCondition?: string | null;
  priceCache?: IPriceCache | null;
  manualValue?: number | null;
  addedAt: Date;
}

function isEligibleForTracking(item: {
  album?: { discogsId?: number; isManual?: boolean } | null;
  manualValue?: number | null;
}): boolean {
  if (!item.album || item.album.isManual || !item.album.discogsId) {
    return false;
  }
  if (item.manualValue != null && item.manualValue > 0) {
    return false;
  }
  return true;
}

/**
 * Compute per-album price variation for a user's eligible Discogs items over
 * the requested period. Returns all comparable items sorted by `changePercent`
 * descending (biggest gain to biggest loss); the UI can re-sort by amount or
 * flip direction client-side without extra requests.
 */
export async function getValueMovers(
  userId: mongoose.Types.ObjectId | string,
  period: ValueChangePeriod = 'all',
  now: Date = new Date()
): Promise<ValueMoversResult> {
  const rawItems = await CollectionItem.find({ user: userId })
    .select('album albumOverrides mediaCondition priceCache manualValue addedAt')
    .populate<{ album: PopulatedMoverSource['album'] }>(
      'album',
      'discogsId isManual title artist cover_image thumb'
    )
    .lean<PopulatedMoverSource[]>();

  const eligibleItems = rawItems.filter(isEligibleForTracking);

  if (eligibleItems.length === 0) {
    return { period, trackedCount: 0, comparedCount: 0, items: [] };
  }

  const discogsIds = [...new Set(eligibleItems.map((item) => item.album!.discogsId!))];

  const snapshots = await ReleasePriceSnapshot.find({ discogsId: { $in: discogsIds } })
    .sort({ discogsId: 1, day: 1 })
    .lean();

  const snapshotsByRelease = new Map<number, typeof snapshots>();
  for (const snap of snapshots) {
    const list = snapshotsByRelease.get(snap.discogsId);
    if (list) {
      list.push(snap);
    } else {
      snapshotsByRelease.set(snap.discogsId, [snap]);
    }
  }

  const windowCutoffDay = period === 'all'
    ? null
    : toDayKey(subtractDays(now, PERIOD_DAYS[period]));

  let trackedCount = 0;
  const movers: ValueMoverItem[] = [];

  for (const rawItem of eligibleItems) {
    const discogsId = rawItem.album!.discogsId!;
    const releaseSnapshots = snapshotsByRelease.get(discogsId) ?? [];
    const series = buildItemPriceSeries(releaseSnapshots, rawItem.mediaCondition, rawItem.priceCache);

    if (series.length === 0) {
      continue;
    }

    trackedCount++;

    const cutoffDay = windowCutoffDay ?? toDayKey(new Date(rawItem.addedAt));
    const startPoint = pickBaselinePoint(series, cutoffDay);
    const endPoint = series[series.length - 1];

    if (!startPoint || !endPoint || startPoint.date >= endPoint.date || startPoint.value <= 0) {
      continue;
    }

    const changeAmount = round2(endPoint.value - startPoint.value);
    const changePercent = round2(((endPoint.value - startPoint.value) / startPoint.value) * 100);

    const resolved = applyAlbumOverrides(rawItem);
    const album = resolved.album!;

    movers.push({
      itemId: String(rawItem._id),
      albumId: String(album._id),
      discogsId,
      title: album.title,
      artist: album.artist,
      coverImage: album.cover_image || album.thumb || '',
      mediaCondition: rawItem.mediaCondition ?? null,
      startDate: startPoint.date,
      endDate: endPoint.date,
      startValue: startPoint.value,
      currentValue: endPoint.value,
      changeAmount,
      changePercent,
    });
  }

  movers.sort((a, b) => b.changePercent - a.changePercent || b.changeAmount - a.changeAmount);

  return {
    period,
    trackedCount,
    comparedCount: movers.length,
    items: movers,
  };
}

/**
 * Fetch the full chronological price series for a single collection item,
 * evaluated at the item's current media condition.
 */
export async function getItemPriceHistory(
  userId: mongoose.Types.ObjectId | string,
  itemId: string
): Promise<ItemPriceHistoryResult | null> {
  if (!mongoose.Types.ObjectId.isValid(itemId)) {
    return null;
  }

  const item = await CollectionItem.findOne({ _id: itemId, user: userId })
    .select('album mediaCondition priceCache manualValue addedAt')
    .populate<{ album: Pick<IAlbum, 'discogsId' | 'isManual'> | null }>('album', 'discogsId isManual')
    .lean();

  if (!item) {
    return null;
  }

  const condition = item.mediaCondition || 'VG+';

  if (!isEligibleForTracking(item)) {
    return {
      eligible: false,
      condition,
      currency: 'USD',
      points: [],
    };
  }

  const snapshots = await ReleasePriceSnapshot.find({ discogsId: item.album!.discogsId! })
    .sort({ day: 1 })
    .lean();

  const points = buildItemPriceSeries(snapshots, item.mediaCondition, item.priceCache);
  const currency = item.priceCache?.currency
    || snapshots[snapshots.length - 1]?.currency
    || 'USD';

  return {
    eligible: true,
    condition,
    currency,
    points,
  };
}
