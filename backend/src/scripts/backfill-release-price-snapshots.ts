/**
 * Seed per-release price history from existing CollectionItem.priceCache records
 * so every Discogs release already in MongoDB starts with a Day-0 baseline.
 *
 * Without this backfill, users would have to wait for two future price syncs
 * before seeing any album appreciation or depreciation. With it, the very next
 * sync produces real deltas.
 *
 * Usage: npx ts-node src/scripts/backfill-release-price-snapshots.ts
 */

import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'path';
import CollectionItem from '../models/CollectionItem';
import type { IPriceCache } from '../models/CollectionItem';
import type { IAlbum } from '../models/Album';
import { recordReleasePriceSnapshot } from '../services/releasePriceSnapshot.service';
import { logger } from '../config/logger.config';

dotenv.config({ path: path.join(__dirname, '../../.env') });

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/musivault';

async function connectDB() {
  logger.info('Connecting to MongoDB...');
  await mongoose.connect(MONGO_URI);
  logger.info('Connected to MongoDB');
}

interface PopulatedBackfillItem {
  album: Pick<IAlbum, 'discogsId' | 'isManual'> | null;
  priceCache?: IPriceCache | null;
  addedAt?: Date;
}

function resolveSnapshotDate(priceCache: IPriceCache, addedAt?: Date): Date {
  if (priceCache.updatedAt) {
    const updated = new Date(priceCache.updatedAt);
    if (!Number.isNaN(updated.getTime())) {
      return updated;
    }
  }
  if (addedAt) {
    const added = new Date(addedAt);
    if (!Number.isNaN(added.getTime())) {
      return added;
    }
  }
  return new Date();
}

export async function backfillReleasePriceSnapshots(isStandalone = false): Promise<number> {
  if (isStandalone) {
    await connectDB();
  }

  try {
    const items = await CollectionItem.find({ priceCache: { $ne: null } })
      .select('album priceCache addedAt')
      .populate<{ album: PopulatedBackfillItem['album'] }>('album', 'discogsId isManual')
      .lean<PopulatedBackfillItem[]>();

    // Deduplicate per release, keeping the most recent priceCache when multiple
    // users own the same pressing.
    const latestByRelease = new Map<number, { priceCache: IPriceCache; date: Date }>();

    for (const item of items) {
      if (!item.album || item.album.isManual || !item.album.discogsId || !item.priceCache) {
        continue;
      }

      const date = resolveSnapshotDate(item.priceCache, item.addedAt);
      const existing = latestByRelease.get(item.album.discogsId);
      if (!existing || date.getTime() > existing.date.getTime()) {
        latestByRelease.set(item.album.discogsId, { priceCache: item.priceCache, date });
      }
    }

    logger.info(`[ReleasePriceBackfill] Seeding baselines for ${latestByRelease.size} release(s)...`);

    let written = 0;
    for (const [discogsId, { priceCache, date }] of latestByRelease) {
      if (await recordReleasePriceSnapshot(discogsId, priceCache, date)) {
        written++;
      }
    }

    logger.info(`[ReleasePriceBackfill] Done: ${written} snapshot(s) written.`);
    return written;
  } catch (err) {
    logger.error({ err }, '[ReleasePriceBackfill] Failed');
    throw err;
  } finally {
    if (isStandalone) {
      await mongoose.disconnect();
    }
  }
}

if (require.main === module) {
  backfillReleasePriceSnapshots(true)
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}
