import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';

const { discogsRequest, albumModel, itemModel, notificationModel, upsertManualMatchNotification } = vi.hoisted(() => ({
  discogsRequest: vi.fn(),
  albumModel: { find: vi.fn() },
  itemModel: { find: vi.fn(), updateOne: vi.fn() },
  notificationModel: { find: vi.fn() },
  upsertManualMatchNotification: vi.fn(),
}));

vi.mock('../config/logger.config', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../models/Album', () => ({ default: albumModel }));
vi.mock('../models/CollectionItem', () => ({ default: itemModel }));
vi.mock('../models/Notification', () => ({ default: notificationModel }));
vi.mock('./notifications.service', () => ({ upsertManualMatchNotification }));
vi.mock('../utils/discogs.utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/discogs.utils')>()),
  discogsRequest,
  delay: async () => undefined,
}));

import {
  bidirectionalSimilarity,
  checkAllManualAlbums,
  findDiscogsMatchForManualAlbum,
  pickBestManualMatch,
} from './manualAlbumMatch.service';
import type { DiscogsSearchResultExtended } from '../types/discogs.types';

const makeHit = (overrides: Partial<DiscogsSearchResultExtended> = {}): DiscogsSearchResultExtended => ({
  id: 100,
  title: 'Indie Band - Brand New Album',
  year: '2026',
  thumb: 'https://img.discogs.com/thumb.jpg',
  format: ['Vinyl', 'LP', 'Album'],
  catno: 'IND-001',
  ...overrides,
});

describe('bidirectionalSimilarity', () => {
  it('prevents a short title from matching a much longer title', () => {
    expect(bidirectionalSimilarity('One', 'One More Time Live In Paris')).toBeLessThan(0.5);
    expect(bidirectionalSimilarity('Brand New Album', 'Brand New Album')).toBe(1);
  });
});

describe('pickBestManualMatch', () => {
  it('matches an exact artist and title and prefers the matching format', () => {
    const cd = makeHit({ id: 101, format: ['CD', 'Album'] });
    const vinyl = makeHit({ id: 102, format: ['Vinyl', 'LP', 'Album'] });

    const match = pickBestManualMatch(
      [cd, vinyl],
      { artist: 'Indie Band', title: 'Brand New Album', year: '2026', format: 'Vinyl' },
      'master',
      'artist_title'
    );

    expect(match).toMatchObject({
      discogsType: 'master',
      discogsId: 102,
      masterId: 102,
      artist: 'Indie Band',
      title: 'Brand New Album',
      matchReason: 'artist_title',
    });
  });

  it('rejects false positives: tribute bands, short-title subsets, wrong decades, promos, and digital-only hits', () => {
    const target = { artist: 'Pink Floyd', title: 'One', year: '2026', format: 'Vinyl' };
    const results = [
      makeHit({ id: 1, title: 'The Australian Pink Floyd Show - One', year: '2026' }),
      makeHit({ id: 2, title: 'Pink Floyd - One Of These Days Live', year: '2026' }),
      makeHit({ id: 3, title: 'Pink Floyd - One', year: '1973' }),
      makeHit({ id: 4, title: 'Pink Floyd - One', year: '2026', format: ['Vinyl', 'Promo'] }),
      makeHit({ id: 5, title: 'Pink Floyd - One', year: '2026', format: ['File', 'FLAC'] }),
    ];

    expect(pickBestManualMatch(results, target, 'release', 'artist_title')).toBeNull();
  });

  it('skips hits whose release id or master_id is in ignoredDiscogsIds', () => {
    const results = [
      makeHit({ id: 200, master_id: 500 }),
      makeHit({ id: 201, master_id: 501 }),
    ];

    const match = pickBestManualMatch(
      results,
      { artist: 'Indie Band', title: 'Brand New Album', format: 'Vinyl', ignoredDiscogsIds: [500, 201] },
      'release',
      'artist_title'
    );

    expect(match).toBeNull();
  });

  it('accepts a catalog-number match even across years and strips Discogs artist suffixes', () => {
    const hit = makeHit({
      id: 300,
      master_id: 900,
      title: 'Indie Band (2) - Brand New Album',
      year: '2022',
      catno: 'IND-001',
    });

    const match = pickBestManualMatch(
      [hit],
      { artist: 'Indie Band', title: 'Brand New Album', year: '2026', catno: 'IND-001', format: 'Vinyl' },
      'release',
      'catno'
    );

    expect(match).toMatchObject({
      discogsType: 'release',
      discogsId: 300,
      masterId: 900,
      artist: 'Indie Band',
      matchReason: 'catno',
    });
  });
});

describe('findDiscogsMatchForManualAlbum', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('tries catalog number first and stops when a valid catno match is found', async () => {
    discogsRequest.mockResolvedValueOnce({
      results: [makeHit({ id: 400, catno: 'IND-001' })],
    });

    const match = await findDiscogsMatchForManualAlbum({
      artist: 'Indie Band',
      title: 'Brand New Album',
      catno: 'IND-001',
      format: 'Vinyl',
    });

    expect(match?.discogsId).toBe(400);
    expect(match?.matchReason).toBe('catno');
    expect(discogsRequest).toHaveBeenCalledTimes(1);
  });

  it('falls back to orphan release search when no master exists yet', async () => {
    discogsRequest
      .mockResolvedValueOnce({ results: [] }) // master search empty
      .mockResolvedValueOnce({ results: [makeHit({ id: 777, master_id: undefined })] }); // orphan release

    const match = await findDiscogsMatchForManualAlbum({
      artist: 'Indie Band',
      title: 'Brand New Album',
      format: 'Vinyl',
    });

    expect(match).toMatchObject({
      discogsType: 'release',
      discogsId: 777,
      masterId: undefined,
      matchReason: 'artist_title',
    });
    expect(discogsRequest).toHaveBeenCalledTimes(2);
  });
});

describe('checkAllManualAlbums', () => {
  const userId = new mongoose.Types.ObjectId();
  const albumId = new mongoose.Types.ObjectId();
  const itemId1 = new mongoose.Types.ObjectId();
  const itemId2 = new mongoose.Types.ObjectId();

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DISCOGS_KEY = 'test-key';
    process.env.DISCOGS_SECRET = 'test-secret';
    itemModel.updateOne.mockResolvedValue({ modifiedCount: 1 });
  });

  it('skips cleanly when Discogs API credentials are not configured', async () => {
    delete process.env.DISCOGS_KEY;

    const result = await checkAllManualAlbums();

    expect(result).toEqual({ checked: 0, matched: 0, skipped: 0, failed: 0, credentialsMissing: true });
    expect(albumModel.find).not.toHaveBeenCalled();
  });

  it('checks manual albums for all users, skips already-notified items, and creates notifications on match', async () => {
    albumModel.find.mockReturnValue({
      select: () => ({
        lean: async () => [{
          _id: albumId,
          title: 'Brand New Album',
          artist: 'Indie Band',
          year: '2026',
          labels: [],
        }],
      }),
    });
    itemModel.find.mockReturnValue({
      select: () => ({
        lean: async () => [
          { _id: itemId1, user: userId, album: albumId, format: { name: 'Vinyl' } },
          { _id: itemId2, user: userId, album: albumId, format: { name: 'CD' } },
        ],
      }),
    });
    // itemId2 already has an unread notification -> skipped without calling Discogs.
    notificationModel.find.mockReturnValue({
      select: () => ({ lean: async () => [{ itemId: itemId2 }] }),
    });
    discogsRequest.mockResolvedValueOnce({ results: [makeHit({ id: 555 })] });

    const progress: [number, number, string][] = [];
    const result = await checkAllManualAlbums((c, t, label) => progress.push([c, t, label]));

    expect(result).toEqual({ checked: 1, matched: 1, skipped: 1, failed: 0 });
    expect(progress).toEqual([[1, 1, 'Indie Band - Brand New Album']]);
    expect(itemModel.updateOne).toHaveBeenCalledWith(
      { _id: itemId1 },
      { $set: { 'manualMatchCheck.lastCheckedAt': expect.any(Date) } }
    );
    expect(upsertManualMatchNotification).toHaveBeenCalledWith({
      userId,
      itemId: itemId1,
      payload: expect.objectContaining({
        albumTitle: 'Brand New Album',
        albumArtist: 'Indie Band',
        albumFormat: 'Vinyl',
        candidate: expect.objectContaining({ discogsId: 555, discogsType: 'master' }),
      }),
    });
  });
});
