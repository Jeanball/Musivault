import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./discogsSync.service', () => ({ checkAllUsers: vi.fn() }));
vi.mock('./manualAlbumMatch.service', () => ({ checkAllManualAlbums: vi.fn() }));
vi.mock('../controllers/collection.controller', () => ({ executePriceSync: vi.fn() }));
vi.mock('./upcomingReleases.service', () => ({
  upcomingWindow: vi.fn(),
  runExclusive: vi.fn(),
  refreshStyle: vi.fn(),
}));

import { checkAllManualAlbums } from './manualAlbumMatch.service';
import { getAdminTaskDefinition } from './adminTasks.service';

const task = () => getAdminTaskDefinition('check-manual-albums')!;

describe('check-manual-albums task', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('is registered as a weekly task', () => {
    expect(task()).toBeDefined();
    expect(task().intervalMs).toBe(7 * 24 * 60 * 60 * 1000);
    expect(task().intervalLabel).toBe('7 days');
  });

  it('streams progress per manual album and completes with a summary', async () => {
    vi.mocked(checkAllManualAlbums).mockImplementation(async (onProgress) => {
      onProgress?.(1, 2, 'Band A - Album 1');
      onProgress?.(2, 2, 'Band B - Album 2');
      return { checked: 2, matched: 1, skipped: 1, failed: 0 };
    });
    const events: Record<string, unknown>[] = [];

    const summary = await task().runBackground((e) => events.push(e), { forceRefresh: false });

    expect(summary).toBe('Checked 2 manual album(s): 1 match(es) found, 1 skipped, 0 failed.');
    expect(events).toEqual([
      { type: 'progress', current: 1, total: 2, label: 'Band A - Album 1' },
      { type: 'progress', current: 2, total: 2, label: 'Band B - Album 2' },
      { type: 'complete', message: summary },
    ]);
  });

  it('completes cleanly when Discogs API credentials are missing', async () => {
    vi.mocked(checkAllManualAlbums).mockResolvedValue({
      checked: 0,
      matched: 0,
      skipped: 0,
      failed: 0,
      credentialsMissing: true,
    });

    await expect(task().runBackground(() => undefined, { forceRefresh: false })).resolves.toContain('not configured');
  });

  it('fails when every check failed so the scheduler retries with backoff', async () => {
    vi.mocked(checkAllManualAlbums).mockResolvedValue({ checked: 0, matched: 0, skipped: 0, failed: 3 });

    await expect(task().runBackground(() => undefined, { forceRefresh: false })).rejects.toThrow('3 failed');
  });
});
