import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockItems: Record<string, unknown>[] = [];

vi.mock('../config/logger.config', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../models/CollectionItem', () => ({
  default: {
    find: () => ({
      select: () => ({
        populate: () => ({
          lean: async () => mockItems,
        }),
      }),
    }),
  },
}));

vi.mock('../services/releasePriceSnapshot.service', () => ({
  recordReleasePriceSnapshot: vi.fn(),
}));

import { recordReleasePriceSnapshot } from '../services/releasePriceSnapshot.service';
import { backfillReleasePriceSnapshots } from './backfill-release-price-snapshots';

describe('backfillReleasePriceSnapshots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockItems.length = 0;
  });

  it('deduplicates by discogsId keeping the newest priceCache and skips manual albums', async () => {
    const older = new Date(2026, 2, 1);
    const newer = new Date(2026, 4, 15);
    mockItems.push(
      {
        album: { discogsId: 100, isManual: false },
        priceCache: { veryGoodPlus: 18, currency: 'USD', updatedAt: older },
      },
      {
        album: { discogsId: 100, isManual: false },
        priceCache: { veryGoodPlus: 24, currency: 'USD', updatedAt: newer },
      },
      {
        album: { isManual: true },
        priceCache: { veryGoodPlus: 10, currency: 'USD', updatedAt: newer },
      },
      {
        album: { discogsId: 200, isManual: false },
        priceCache: { veryGoodPlus: 35, currency: 'USD' },
        addedAt: older,
      }
    );

    vi.mocked(recordReleasePriceSnapshot).mockResolvedValue(true);

    const written = await backfillReleasePriceSnapshots();

    expect(written).toBe(2);
    expect(recordReleasePriceSnapshot).toHaveBeenCalledTimes(2);
    expect(recordReleasePriceSnapshot).toHaveBeenCalledWith(
      100,
      expect.objectContaining({ veryGoodPlus: 24 }),
      newer
    );
    expect(recordReleasePriceSnapshot).toHaveBeenCalledWith(
      200,
      expect.objectContaining({ veryGoodPlus: 35 }),
      older
    );
  });
});
