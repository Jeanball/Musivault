import CollectionItem from '../models/CollectionItem';
import AdminTaskExecution from '../models/AdminTaskExecution';
import type { IAlbum } from '../models/Album';
import { executePriceSync } from '../controllers/collection.controller';
import type { PopulatedCollectionItem } from '../controllers/collection.controller';
import { getPriceTTLHours } from '../utils/price.utils';
import { recordAllUserSnapshots } from './valueSnapshot.service';
import { checkAllUsers } from './discogsSync.service';
import { checkAllManualAlbums } from './manualAlbumMatch.service';
import ExchangeRates from '../models/ExchangeRates';
import UpcomingRelease from '../models/UpcomingRelease';
import { getAllDistinctStyles } from './collection.service';
import { delay, MB_RATE_LIMIT_MS } from './musicbrainz.service';
import { upcomingWindow, runExclusive, refreshStyle } from './upcomingReleases.service';

// ===== Types =====

export interface AdminTaskSummary {
  id: string;
  intervalLabel: string;
  nextExecutionAt: string | null;
  lastExecutionAt: string | null;
  lastDurationMs: number | null;
  lastStatus: 'success' | 'failed' | null;
  isRunning: boolean;
}

export interface AdminTaskExecutionRecord {
  taskId: string;
  executedAt: Date;
  durationMs: number;
  status: 'success' | 'failed';
  trigger: 'auto' | 'manual';
  details?: string;
}

export interface TaskProgressEvent {
  type: string;
  [key: string]: unknown;
}

export interface AdminTaskDefinition {
  id: string;
  intervalMs: number;
  intervalLabel: string;
  getNextExecutionAt: (lastExecution: AdminTaskExecutionRecord | null) => Promise<Date | null> | Date | null;
  runBackground: (
    onProgress: (event: TaskProgressEvent) => void,
    options: { forceRefresh: boolean }
  ) => Promise<string>;
}

// ===== Helpers =====

/**
 * Advance a date forward by `intervalMs` until it is in the future.
 * Ensures the "Next Execution" date always shows an upcoming date.
 */
function rollForward(base: Date, intervalMs: number): Date {
  const now = Date.now();
  let ts = base.getTime();
  while (ts <= now) {
    ts += intervalMs;
  }
  return new Date(ts);
}

// ===== Task Definitions =====

const ADMIN_TASKS: AdminTaskDefinition[] = [
  {
    id: 'refresh-prices',
    get intervalMs() { return getPriceTTLHours() * 60 * 60 * 1000; },
    get intervalLabel() { return `${Math.round(getPriceTTLHours() / 24)} days`; },
    getNextExecutionAt: async (lastExecution) => {
      if (!lastExecution) return new Date();
      const intervalMs = getPriceTTLHours() * 60 * 60 * 1000;
      return rollForward(lastExecution.executedAt, intervalMs);
    },
    runBackground: async (onProgress, options) => {
      const allItems = await CollectionItem.find({})
        .populate<{ album: IAlbum }>('album');

      const result = await executePriceSync(
        allItems as unknown as PopulatedCollectionItem[],
        {
          forceRefresh: options.forceRefresh,
          logLabel: options.forceRefresh ? 'AdminPriceSync' : 'AutoPriceSync',
          onProgress: (event) => onProgress(event as TaskProgressEvent),
        }
      );

      // This task is what paces the value history: it runs on the price TTL and
      // it is the only moment prices actually move. No separate daily job.
      await recordAllUserSnapshots();

      onProgress({
        type: 'complete',
        synced: result.syncedReleases,
        syncedItems: result.syncedItems,
        skipped: result.skippedFresh + result.skippedNoData,
        total: result.totalReleases,
        totalItems: result.totalItems,
        totalValue: result.totalValue,
        currency: result.currency,
        forceRefresh: result.forceRefresh,
      });

      return options.forceRefresh
        ? `Refreshed ${result.syncedReleases} releases (${result.syncedItems} items).`
        : `Synced ${result.syncedReleases} releases (${result.syncedItems} items). ${result.skippedFresh} already fresh.`;
    },
  },
  {
    id: 'check-discogs-collections',
    intervalMs: 7 * 24 * 60 * 60 * 1000,
    get intervalLabel() { return '7 days'; },
    getNextExecutionAt: async (lastExecution) => {
      if (!lastExecution) return new Date();
      return rollForward(lastExecution.executedAt, 7 * 24 * 60 * 60 * 1000);
    },
    // Read-only: refreshes each connected user's Discogs report, never applies. The run fails only if
    // every check failed, so the scheduler retries it with backoff; one bad token doesn't hide the rest.
    runBackground: async (onProgress) => {
      const result = await checkAllUsers((current, total, username) =>
        onProgress({ type: 'progress', current, total, label: username })
      );
      const summary = `Checked ${result.checked} Discogs collection(s), ${result.failed} failed, ${result.skipped} skipped (busy).`;
      if (result.checked === 0 && result.failed > 0) {
        throw new Error(summary);
      }
      onProgress({ type: 'complete', message: summary });
      return summary;
    },
  },
  {
    id: 'check-manual-albums',
    intervalMs: 7 * 24 * 60 * 60 * 1000,
    get intervalLabel() { return '7 days'; },
    getNextExecutionAt: async (lastExecution) => {
      if (!lastExecution) return new Date();
      return rollForward(lastExecution.executedAt, 7 * 24 * 60 * 60 * 1000);
    },
    // Searches Discogs' global catalog for manually added albums across all users (no Discogs account needed)
    // and notifies owners when a match is found; never modifies any collection item automatically.
    runBackground: async (onProgress) => {
      const result = await checkAllManualAlbums((current, total, label) =>
        onProgress({ type: 'progress', current, total, label })
      );
      if (result.credentialsMissing) {
        const summary = 'Skipped manual album check: Discogs API credentials are not configured.';
        onProgress({ type: 'complete', message: summary });
        return summary;
      }
      const summary = `Checked ${result.checked} manual album(s): ${result.matched} match(es) found, ${result.skipped} skipped, ${result.failed} failed.`;
      if (result.checked === 0 && result.failed > 0) {
        throw new Error(summary);
      }
      onProgress({ type: 'complete', message: summary });
      return summary;
    },
  },
  {
    id: 'refresh-exchange-rates',
    intervalMs: 24 * 60 * 60 * 1000,
    get intervalLabel() { return '1 day'; },
    getNextExecutionAt: async (lastExecution) => {
      if (!lastExecution) return new Date();
      return rollForward(lastExecution.executedAt, 24 * 60 * 60 * 1000);
    },
    runBackground: async (onProgress) => {
      const fetchUsdRates = async (url: string): Promise<Record<string, number>> => {
        const fetchRes = await fetch(url);
        if (!fetchRes.ok) {
          throw new Error(`Failed to fetch exchange rates from ${url}: ${fetchRes.statusText}`);
        }
        const data = await fetchRes.json() as { rates?: Record<string, number> };
        if (!data || !data.rates) {
          throw new Error(`Invalid response structure from ${url}.`);
        }
        return data.rates;
      };

      let rates: Record<string, number>;
      let source = 'open.er-api.com';
      const ratesMap = new Map<string, number>();
      try {
        rates = await fetchUsdRates('https://open.er-api.com/v6/latest/USD');
      } catch (primaryError) {
        // Fallback: AllRatesToday's keyless endpoint returns the same shape
        // (ECB reference rates, ~30 currencies). Keep previously stored rates
        // for any currency it does not cover.
        try {
          rates = await fetchUsdRates('https://allratestoday.com/api/open/latest/USD');
        } catch {
          throw primaryError;
        }
        source = 'AllRatesToday (https://allratestoday.com) fallback';
        const existing = await ExchangeRates.findOne({ baseCurrency: 'USD' });
        if (existing) {
          for (const [currency, rate] of existing.rates) {
            ratesMap.set(currency, rate);
          }
        }
      }

      for (const [currency, rate] of Object.entries(rates)) {
        ratesMap.set(currency, rate);
      }

      await ExchangeRates.findOneAndUpdate(
        { baseCurrency: 'USD' },
        { rates: ratesMap, lastUpdated: new Date() },
        { upsert: true, new: true }
      );

      onProgress({ type: 'complete' });

      return `Fetched and updated daily exchange rates from ${source}.`;
    },
  },
  {
    id: 'refresh-upcoming-releases',
    intervalMs: 7 * 24 * 60 * 60 * 1000,
    get intervalLabel() { return '7 days'; },
    getNextExecutionAt: async (lastExecution) => {
      if (!lastExecution) return new Date();
      return rollForward(lastExecution.executedAt, 7 * 24 * 60 * 60 * 1000);
    },
    runBackground: async (onProgress) => {
      const styles = await getAllDistinctStyles();
      if (styles.length === 0) {
        onProgress({ type: 'complete' });
        return 'No styles found across any collection — nothing to fetch.';
      }

      const window = upcomingWindow();
      const { dateFrom } = window;

      // One search per style: MusicBrainz serves at most 500 results per search,
      // far fewer than the window holds when it is not scoped by style.
      // Held exclusively so a follow-triggered fetch cannot overlap it.
      let matchedCount = 0;
      const seenMbids = new Set<string>();
      await runExclusive(async () => {
        for (let i = 0; i < styles.length; i++) {
          const style = styles[i];
          const mbids = await refreshStyle(style, window, (pass, maxPasses, current, total) =>
            onProgress({
              type: 'progress',
              current,
              total,
              label: `"${style}" (${i + 1}/${styles.length}, pass ${pass}/${maxPasses})`,
            })
          );
          mbids.forEach((mbid) => seenMbids.add(mbid));
          matchedCount += mbids.length;
          if (i < styles.length - 1) await delay(MB_RATE_LIMIT_MS);
        }
      });

      // Clean up entries that fell out of the display window (dates before dateFrom).
      // Entries for styles nobody wants any more (or stored under an older casing) go too.
      const staleResult = await UpcomingRelease.deleteMany({
        $or: [{ firstReleaseDate: { $lt: dateFrom } }, { style: { $nin: styles } }],
      });

      onProgress({ type: 'complete' });

      return `Matched ${matchedCount} (release, style) pairs across ${seenMbids.size} release groups and ${styles.length} styles. Removed ${staleResult.deletedCount} stale entries.`;
    },
  },
];

// ===== Public API =====

export function getAdminTaskDefinitions(): AdminTaskDefinition[] {
  return ADMIN_TASKS;
}

export function getAdminTaskDefinition(taskId: string): AdminTaskDefinition | undefined {
  return ADMIN_TASKS.find(task => task.id === taskId);
}

export async function listAdminTasks(isRunningFn?: (taskId: string) => boolean): Promise<AdminTaskSummary[]> {
  const taskIds = ADMIN_TASKS.map(task => task.id);
  const executions = await AdminTaskExecution.find({ taskId: { $in: taskIds } })
    .sort({ executedAt: -1 })
    .lean<AdminTaskExecutionRecord[]>();

  const latestExecutionByTask = new Map<string, AdminTaskExecutionRecord>();
  for (const execution of executions) {
    if (!latestExecutionByTask.has(execution.taskId)) {
      latestExecutionByTask.set(execution.taskId, execution);
    }
  }

  return Promise.all(
    ADMIN_TASKS.map(async (task) => {
      const lastExecution = latestExecutionByTask.get(task.id) || null;
      const nextExecutionAt = await task.getNextExecutionAt(lastExecution);

      return {
        id: task.id,
        intervalLabel: task.intervalLabel,
        nextExecutionAt: nextExecutionAt?.toISOString() ?? null,
        lastExecutionAt: lastExecution?.executedAt?.toISOString?.() ?? null,
        lastDurationMs: lastExecution?.durationMs ?? null,
        lastStatus: lastExecution?.status ?? null,
        isRunning: isRunningFn ? isRunningFn(task.id) : false,
      };
    })
  );
}

export async function recordAdminTaskExecution(params: {
  taskId: string;
  durationMs: number;
  status: 'success' | 'failed';
  trigger: 'auto' | 'manual';
  details?: string;
}) {
  await AdminTaskExecution.create({
    taskId: params.taskId,
    durationMs: params.durationMs,
    status: params.status,
    trigger: params.trigger,
    details: params.details || '',
    executedAt: new Date(),
  });
}

export async function getAdminTaskLogs(limit: number = 50, taskId?: string) {
  const filter: Record<string, unknown> = {};
  if (taskId) {
    filter.taskId = taskId;
  }

  return AdminTaskExecution.find(filter)
    .sort({ executedAt: -1 })
    .limit(limit)
    .lean();
}
