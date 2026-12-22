/**
 * Automatic Migration Runner
 * 
 * Tracks executed migrations in MongoDB and only runs pending ones.
 * Admins don't need to do anything - migrations run automatically on startup.
 * 
 * Migration types:
 * - 'blocking': Runs before server starts (schema changes, index updates)
 * - 'background': Runs after server starts (data backfills, price fetches)
 */

import Migration from '../models/Migration';
import { migrateIndexes } from './migrate-indexes';
import { cleanupArtistNames } from './cleanup-artist-names';
import { migrateAlbumData } from './migrate-album-data';
import { backfillValueSnapshots } from './backfill-value-snapshots';
import { backfillCustomFieldUuids } from './backfill-custom-field-uuids';
import { backfillManualAlbumOwners } from './backfill-manual-album-owners';
import { backfillReleasePriceSnapshots } from './backfill-release-price-snapshots';
import { logger } from '../config/logger.config';

interface MigrationDefinition {
  id: string;
  description: string;
  type: 'blocking' | 'background';
  run: () => Promise<string>;
}

/**
 * Registry of all migrations, ordered chronologically.
 * New migrations should be added at the bottom of this array.
 * 
 * IMPORTANT: Never remove or rename a migration ID once it's been released.
 * If a migration needs to be re-run, create a new migration entry.
 */
const MIGRATIONS: MigrationDefinition[] = [
  {
    id: '2026-03-15_migrate-indexes',
    description: 'Update database indexes for sparse unique constraints',
    type: 'blocking',
    run: async () => {
      await migrateIndexes();
      return 'Indexes updated';
    }
  },
  {
    id: '2026-03-15_cleanup-artist-names',
    description: 'Remove numeric suffixes from artist names (e.g. "Artist (2)" -> "Artist")',
    type: 'blocking',
    run: async () => {
      await cleanupArtistNames();
      return 'Artist names cleaned';
    }
  },
  {
    id: '2026-03-28_album-data-backfill',
    description: 'Backfill missing album metadata, format details, and price cache from Discogs',
    type: 'background',
    run: async () => {
      await migrateAlbumData();
      return 'Album data backfill complete';
    }
  },
  {
    id: '2026-08-01_label-discogs-ids',
    description: 'Backfill Discogs label ids so albums can link to the label official website',
    type: 'background',
    run: async () => {
      await migrateAlbumData();
      return 'Label ids backfill complete';
    }
  },
  {
    id: '2026-08-09_backfill-value-snapshots',
    description: 'Seed the collection value history from each item addedAt date',
    type: 'background',
    run: async () => {
      const points = await backfillValueSnapshots();
      return `${points} value snapshot(s) written`;
    }
  },
  {
    id: '2026-10-03_cleanup-multi-artist-suffixes',
    description: 'Remove numeric suffixes from every artist of multi-artist releases (e.g. "Bane (2), Grade (2)" -> "Bane, Grade")',
    type: 'blocking',
    run: async () => {
      await cleanupArtistNames();
      return 'Multi-artist names cleaned';
    }
  },
  {
    id: '2026-10-04_album-data-backfill-2',
    description: 'Fill in labels, tracklist, styles, format details and prices of albums imported by CSV since 1.15',
    type: 'background',
    run: async () => {
      await migrateAlbumData();
      return 'Album data backfill complete';
    }
  },
  {
    id: '2026-11-14_custom-field-uuids',
    description: 'Give existing custom fields a hidden uuid so CSV exports survive a rename',
    type: 'background',
    run: async () => {
      const fields = await backfillCustomFieldUuids();
      return `${fields} custom field uuid(s) assigned`;
    }
  },
  {
    id: '2026-11-16_discogs-genres',
    description: 'Backfill the broad Discogs genres used by the collection genre filter',
    type: 'background',
    run: async () => {
      await migrateAlbumData();
      return 'Discogs genres backfill complete';
    }
  },
  {
    id: '2026-12-03_manual-album-owners',
    description: 'Give every manual album an owner, splitting one still shared by more than one user',
    type: 'blocking',
    run: async () => {
      await backfillManualAlbumOwners();
      return 'Manual album owners assigned';
    }
  },
  {
    id: '2026-12-22_backfill-release-price-snapshots',
    description: 'Seed per-release price history baselines from existing price caches',
    type: 'background',
    run: async () => {
      const count = await backfillReleasePriceSnapshots();
      return `${count} release price snapshot(s) written`;
    }
  },
];

/**
 * Run all pending migrations automatically.
 * Called on server startup after database connection.
 * 
 * - Blocking migrations run sequentially before the server starts accepting requests.
 * - Background migrations are launched after blocking ones complete (fire-and-forget).
 */
export async function runPendingMigrations(): Promise<void> {
  const executed = await Migration.find({}, 'migrationId status').lean();
  const executedMap = new Map(executed.map(m => [m.migrationId, m.status]));

  const pending = MIGRATIONS.filter(m => {
    const status = executedMap.get(m.id);
    // Run if never executed, or if it previously failed
    return !status || status === 'failed';
  });

  if (pending.length === 0) {
    logger.info('No pending migrations.');
    return;
  }

  const blockingMigrations = pending.filter(m => m.type === 'blocking');
  const backgroundMigrations = pending.filter(m => m.type === 'background');

  logger.info(`Found ${pending.length} pending migration(s): ${blockingMigrations.length} blocking, ${backgroundMigrations.length} background`);

  // Run blocking migrations sequentially
  for (const migration of blockingMigrations) {
    await executeMigration(migration);
  }

  // Launch background migrations (non-blocking, fire-and-forget).
  // They run one after the other: several of them call the same backfill, and two
  // concurrent runs over the same documents fail with a Mongoose VersionError.
  if (backgroundMigrations.length > 0) {
    logger.info(`Launching ${backgroundMigrations.length} background migration(s)...`);
    activeBackgroundMigrations += backgroundMigrations.length;

    void (async () => {
      for (const migration of backgroundMigrations) {
        try {
          await executeMigration(migration);
        } catch (err) {
          logger.error({ err }, `Background migration ${migration.id} error`);
        } finally {
          activeBackgroundMigrations--;
        }
      }
    })();
  }
}

let activeBackgroundMigrations = 0;

export function isBackgroundMigrationRunning(): boolean {
  return activeBackgroundMigrations > 0;
}

/**
 * Execute a single migration and record the result.
 */
async function executeMigration(migration: MigrationDefinition): Promise<void> {
  const label = migration.type === 'blocking' ? 'BLOCKING' : 'BACKGROUND';
  logger.info(`[Migration] [${label}] Running: ${migration.id} - ${migration.description}`);
  const start = Date.now();

  try {
    const details = await migration.run();
    const durationMs = Date.now() - start;

    await Migration.findOneAndUpdate(
      { migrationId: migration.id },
      {
        migrationId: migration.id,
        description: migration.description,
        executedAt: new Date(),
        durationMs,
        status: 'success',
        details,
      },
      { upsert: true }
    );

    logger.info(`[Migration] ${migration.id} completed in ${durationMs}ms`);
  } catch (error) {
    const durationMs = Date.now() - start;

    await Migration.findOneAndUpdate(
      { migrationId: migration.id },
      {
        migrationId: migration.id,
        description: migration.description,
        executedAt: new Date(),
        durationMs,
        status: 'failed',
        details: (error instanceof Error && error.message) || String(error),
      },
      { upsert: true }
    );

    logger.error({ err: error }, `[Migration] ${migration.id} FAILED after ${durationMs}ms`);
    // Don't throw - allow other migrations to continue
  }
}
