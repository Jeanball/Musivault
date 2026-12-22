import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';

const mockCollectionItems: Record<string, unknown>[] = [];
let mockSingleItem: Record<string, unknown> | null = null;
const mockSnapshots: Record<string, unknown>[] = [];
let mockLatestSnapshot: Record<string, unknown> | null = null;

vi.mock('../config/logger.config', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../models/CollectionItem', () => ({
  default: {
    find: () => ({
      select: () => ({
        populate: () => ({
          lean: async () => mockCollectionItems,
        }),
      }),
    }),
    findOne: () => ({
      select: () => ({
        populate: () => ({
          lean: async () => mockSingleItem,
        }),
      }),
    }),
  },
}));

vi.mock('../models/ReleasePriceSnapshot', () => ({
  default: {
    findOne: vi.fn(() => ({
      sort: () => ({
        lean: async () => mockLatestSnapshot,
      }),
    })),
    findOneAndUpdate: vi.fn(async () => undefined),
    find: vi.fn(() => ({
      sort: () => ({
        lean: async () => mockSnapshots,
      }),
    })),
  },
}));

import ReleasePriceSnapshot from '../models/ReleasePriceSnapshot';
import {
  buildItemPriceSeries,
  getItemPriceHistory,
  getPriceForCondition,
  getValueMovers,
  parseValueChangePeriod,
  pickBaselinePoint,
  recordReleasePriceSnapshot,
} from './releasePriceSnapshot.service';

const userId = new mongoose.Types.ObjectId();

describe('releasePriceSnapshot.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCollectionItems.length = 0;
    mockSnapshots.length = 0;
    mockSingleItem = null;
    mockLatestSnapshot = null;
  });

  describe('parseValueChangePeriod', () => {
    it('accepts supported periods and falls back to all', () => {
      expect(parseValueChangePeriod('30d')).toBe('30d');
      expect(parseValueChangePeriod('90d')).toBe('90d');
      expect(parseValueChangePeriod('1y')).toBe('1y');
      expect(parseValueChangePeriod('all')).toBe('all');
      expect(parseValueChangePeriod('invalid')).toBe('all');
      expect(parseValueChangePeriod(undefined)).toBe('all');
    });
  });

  describe('getPriceForCondition', () => {
    it('matches grade fallback rules (M<->NM, default VG+)', () => {
      expect(getPriceForCondition({ nearMint: 40, veryGoodPlus: 25 }, 'M')).toBe(40);
      expect(getPriceForCondition({ mint: 50, veryGoodPlus: 25 }, 'NM')).toBe(50);
      expect(getPriceForCondition({ veryGoodPlus: 25, nearMint: 40 }, null)).toBe(25);
      expect(getPriceForCondition({ nearMint: 40 }, undefined)).toBe(40);
      expect(getPriceForCondition({ veryGood: 12 }, 'VG')).toBe(12);
    });
  });

  describe('recordReleasePriceSnapshot', () => {
    it('skips when discogsId or prices are missing', async () => {
      expect(await recordReleasePriceSnapshot(null, { veryGoodPlus: 20, currency: 'USD' })).toBe(false);
      expect(await recordReleasePriceSnapshot(123, null)).toBe(false);
      expect(await recordReleasePriceSnapshot(123, { currency: 'USD' })).toBe(false);
      expect(ReleasePriceSnapshot.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('writes a snapshot when no prior snapshot exists', async () => {
      const when = new Date(2026, 4, 10, 14, 0, 0);
      const written = await recordReleasePriceSnapshot(
        42,
        { nearMint: 50.126, veryGoodPlus: 30, currency: 'USD', updatedAt: when },
        when
      );

      expect(written).toBe(true);
      expect(ReleasePriceSnapshot.findOneAndUpdate).toHaveBeenCalledWith(
        { discogsId: 42, day: '2026-05-10' },
        {
          $set: expect.objectContaining({
            currency: 'USD',
            nearMint: 50.13,
            veryGoodPlus: 30,
            mint: null,
          }),
        },
        { upsert: true }
      );
    });

    it('deduplicates unchanged prices to keep the collection sparse', async () => {
      mockLatestSnapshot = {
        discogsId: 42,
        day: '2026-05-01',
        currency: 'USD',
        nearMint: 50,
        veryGoodPlus: 30,
        mint: null,
        veryGood: null,
        goodPlus: null,
        good: null,
        fair: null,
        poor: null,
      };

      const written = await recordReleasePriceSnapshot(
        42,
        { nearMint: 50, veryGoodPlus: 30, currency: 'USD' },
        new Date(2026, 4, 10)
      );

      expect(written).toBe(false);
      expect(ReleasePriceSnapshot.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('writes a new snapshot when at least one grade changes', async () => {
      mockLatestSnapshot = {
        discogsId: 42,
        day: '2026-05-01',
        currency: 'USD',
        nearMint: 50,
        veryGoodPlus: 30,
      };

      const written = await recordReleasePriceSnapshot(
        42,
        { nearMint: 55, veryGoodPlus: 30, currency: 'USD' },
        new Date(2026, 4, 10)
      );

      expect(written).toBe(true);
      expect(ReleasePriceSnapshot.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });
  });

  describe('buildItemPriceSeries & pickBaselinePoint', () => {
    it('appends the latest priceCache observation day when sparse storage skipped writing', () => {
      const series = buildItemPriceSeries(
        [{ day: '2026-01-01', veryGoodPlus: 20, currency: 'USD' }],
        'VG+',
        { veryGoodPlus: 20, currency: 'USD', updatedAt: new Date(2026, 0, 15, 10, 0) }
      );

      expect(series).toEqual([
        { date: '2026-01-01', value: 20 },
        { date: '2026-01-15', value: 20 },
      ]);
    });

    it('picks the latest point on or before cutoffDay, falling back to the first point', () => {
      const points = [
        { date: '2026-01-01', value: 10 },
        { date: '2026-01-20', value: 15 },
        { date: '2026-02-10', value: 25 },
      ];

      expect(pickBaselinePoint(points, '2026-01-25')).toEqual({ date: '2026-01-20', value: 15 });
      expect(pickBaselinePoint(points, '2025-12-01')).toEqual({ date: '2026-01-01', value: 10 });
    });
  });

  describe('getValueMovers', () => {
    it('ranks eligible Discogs items from biggest gain to biggest loss, excludes manual values, and applies overrides', async () => {
      const idGain = new mongoose.Types.ObjectId();
      const idLoss = new mongoose.Types.ObjectId();
      const idManual = new mongoose.Types.ObjectId();
      const idManualOverride = new mongoose.Types.ObjectId();
      const idSinglePoint = new mongoose.Types.ObjectId();

      mockCollectionItems.push(
        {
          _id: idGain,
          album: { _id: 'a1', discogsId: 101, isManual: false, title: 'Shared Title', artist: 'Artist A', cover_image: '/a.jpg' },
          albumOverrides: { title: 'Custom Title' },
          mediaCondition: 'NM',
          priceCache: { nearMint: 60, veryGoodPlus: 30, currency: 'USD', updatedAt: new Date(2026, 5, 20) },
          addedAt: new Date(2026, 0, 1),
        },
        {
          _id: idLoss,
          album: { _id: 'a2', discogsId: 102, isManual: false, title: 'Album B', artist: 'Artist B', cover_image: '/b.jpg' },
          mediaCondition: 'VG+',
          priceCache: { veryGoodPlus: 15, currency: 'USD', updatedAt: new Date(2026, 5, 20) },
          addedAt: new Date(2026, 0, 1),
        },
        {
          _id: idManual,
          album: { _id: 'a3', isManual: true, title: 'Manual Album', artist: 'Artist C', cover_image: '' },
          manualValue: 100,
          addedAt: new Date(2026, 0, 1),
        },
        {
          _id: idManualOverride,
          album: { _id: 'a4', discogsId: 101, isManual: false, title: 'Overridden', artist: 'Artist A', cover_image: '/a.jpg' },
          manualValue: 80,
          priceCache: { nearMint: 60, currency: 'USD', updatedAt: new Date(2026, 5, 20) },
          addedAt: new Date(2026, 0, 1),
        },
        {
          _id: idSinglePoint,
          album: { _id: 'a5', discogsId: 105, isManual: false, title: 'New Arrival', artist: 'Artist D', cover_image: '/d.jpg' },
          mediaCondition: 'VG+',
          priceCache: { veryGoodPlus: 25, currency: 'USD', updatedAt: new Date(2026, 5, 20) },
          addedAt: new Date(2026, 5, 20),
        }
      );

      mockSnapshots.push(
        { discogsId: 101, day: '2026-01-10', nearMint: 40, veryGoodPlus: 20, currency: 'USD' },
        { discogsId: 101, day: '2026-06-20', nearMint: 60, veryGoodPlus: 30, currency: 'USD' },
        { discogsId: 102, day: '2026-01-10', veryGoodPlus: 20, currency: 'USD' },
        { discogsId: 102, day: '2026-06-20', veryGoodPlus: 15, currency: 'USD' },
        { discogsId: 105, day: '2026-06-20', veryGoodPlus: 25, currency: 'USD' }
      );

      const result = await getValueMovers(userId, 'all', new Date(2026, 5, 21));

      expect(result.period).toBe('all');
      expect(result.trackedCount).toBe(3);
      expect(result.comparedCount).toBe(2);
      expect(result.items).toHaveLength(2);
      expect(result.items[0]).toMatchObject({
        itemId: String(idGain),
        title: 'Custom Title',
        mediaCondition: 'NM',
        startValue: 40,
        currentValue: 60,
        changeAmount: 20,
        changePercent: 50,
      });
      expect(result.items[1]).toMatchObject({
        itemId: String(idLoss),
        startValue: 20,
        currentValue: 15,
        changeAmount: -5,
        changePercent: -25,
      });
    });

    it('uses the 30d window baseline when period is 30d', async () => {
      const id = new mongoose.Types.ObjectId();
      mockCollectionItems.push({
        _id: id,
        album: { _id: 'a1', discogsId: 201, isManual: false, title: 'Window Test', artist: 'Artist', cover_image: '' },
        mediaCondition: 'VG+',
        priceCache: { veryGoodPlus: 45, currency: 'USD', updatedAt: new Date(2026, 5, 20) },
        addedAt: new Date(2025, 0, 1),
      });

      mockSnapshots.push(
        { discogsId: 201, day: '2026-01-01', veryGoodPlus: 10, currency: 'USD' },
        { discogsId: 201, day: '2026-05-15', veryGoodPlus: 30, currency: 'USD' },
        { discogsId: 201, day: '2026-06-20', veryGoodPlus: 45, currency: 'USD' }
      );

      const res30d = await getValueMovers(userId, '30d', new Date(2026, 5, 21));
      expect(res30d.items[0]).toMatchObject({
        startDate: '2026-05-15',
        endDate: '2026-06-20',
        startValue: 30,
        currentValue: 45,
        changeAmount: 15,
        changePercent: 50,
      });

      const resAll = await getValueMovers(userId, 'all', new Date(2026, 5, 21));
      expect(resAll.items[0]).toMatchObject({
        startDate: '2026-01-01',
        endDate: '2026-06-20',
        startValue: 10,
        currentValue: 45,
        changeAmount: 35,
        changePercent: 350,
      });
    });
  });

  describe('getItemPriceHistory', () => {
    it('returns null for an invalid itemId or missing item', async () => {
      expect(await getItemPriceHistory(userId, 'not-an-id')).toBeNull();
      expect(await getItemPriceHistory(userId, String(new mongoose.Types.ObjectId()))).toBeNull();
    });

    it('marks manual-value items as ineligible', async () => {
      const id = String(new mongoose.Types.ObjectId());
      mockSingleItem = {
        _id: id,
        album: { discogsId: 101, isManual: false },
        manualValue: 50,
        mediaCondition: 'NM',
      };

      const res = await getItemPriceHistory(userId, id);
      expect(res).toEqual({
        eligible: false,
        condition: 'NM',
        currency: 'USD',
        points: [],
      });
    });

    it('returns condition-matched points for a Discogs item', async () => {
      const id = String(new mongoose.Types.ObjectId());
      mockSingleItem = {
        _id: id,
        album: { discogsId: 301, isManual: false },
        mediaCondition: 'NM',
        priceCache: { nearMint: 42, veryGoodPlus: 25, currency: 'USD', updatedAt: new Date(2026, 5, 20) },
      };
      mockSnapshots.push(
        { discogsId: 301, day: '2026-04-01', nearMint: 35, veryGoodPlus: 20, currency: 'USD' },
        { discogsId: 301, day: '2026-05-01', nearMint: 40, veryGoodPlus: 22, currency: 'USD' }
      );

      const res = await getItemPriceHistory(userId, id);
      expect(res).toEqual({
        eligible: true,
        condition: 'NM',
        currency: 'USD',
        points: [
          { date: '2026-04-01', value: 35 },
          { date: '2026-05-01', value: 40 },
          { date: '2026-06-20', value: 42 },
        ],
      });
    });
  });
});
