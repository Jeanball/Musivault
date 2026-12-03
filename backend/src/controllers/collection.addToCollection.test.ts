import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Request, Response } from 'express';
import { addToCollection } from './collection.controller';
import Album from '../models/Album';
import CollectionItem from '../models/CollectionItem';
import { fetchByReleaseId, getMarketplaceStats } from '../services/discogs.service';
import { upsertAlbumFromDiscogs } from '../services/import.service';
import { downloadCoverToLocal } from '../utils/cover.utils';

vi.mock('../config/logger.config', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../models/Album', () => ({
    default: Object.assign(
        vi.fn(function (this: Record<string, unknown>, data: Record<string, unknown>) {
            Object.assign(this, data, { save: vi.fn() });
        }),
        { findOne: vi.fn() }
    ),
}));
vi.mock('../models/CollectionItem', () => ({
    default: Object.assign(
        vi.fn(function (this: Record<string, unknown>, data: Record<string, unknown>) {
            Object.assign(this, data, { save: vi.fn() });
        }),
        { findOne: vi.fn().mockResolvedValue(null) }
    ),
}));
vi.mock('../services/discogs.service', () => ({
    fetchByReleaseId: vi.fn(),
    getMarketplaceStats: vi.fn().mockResolvedValue(null),
    mapReleaseToAlbumUpdate: vi.fn(),
}));
vi.mock('../services/import.service', () => ({ csvImportService: {}, upsertAlbumFromDiscogs: vi.fn() }));
vi.mock('../utils/cover.utils', () => ({ downloadCoverToLocal: vi.fn(async (url: string) => url) }));

const mockReq = (body: Record<string, unknown>) => ({ user: { _id: 'user-1' }, body }) as unknown as Request;
const mockRes = () => {
    const res: Partial<Response> = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    return res as Response;
};

describe('addToCollection: new album metadata (A-2)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(Album.findOne).mockResolvedValue(null);
        vi.mocked(CollectionItem.findOne).mockResolvedValue(null);
        vi.mocked(getMarketplaceStats).mockResolvedValue(null);
    });

    it("builds a new shared album from Discogs' own data, not the client's claimed fields", async () => {
        vi.mocked(fetchByReleaseId).mockResolvedValue({
            discogsId: 123, title: 'Real Title', artist: 'Real Artist', year: '1999',
            thumb: 'https://img.discogs.com/real-thumb.jpg', cover_image: 'https://img.discogs.com/real-cover.jpg',
            genres: ['Jazz'], styles: ['Fusion'], tracklist: [], labels: [],
        });
        vi.mocked(upsertAlbumFromDiscogs).mockResolvedValue({ _id: 'album-1' } as any);

        await addToCollection(mockReq({
            discogsId: 123, title: 'Fake Title', artist: 'Fake Artist', year: '1900',
            thumb: '', cover_image: '', format: { name: 'Vinyl', descriptions: [], text: '' },
        }), mockRes());

        expect(fetchByReleaseId).toHaveBeenCalledWith(123);
        expect(upsertAlbumFromDiscogs).toHaveBeenCalledWith(expect.objectContaining({ title: 'Real Title', artist: 'Real Artist' }));
        expect(CollectionItem).toHaveBeenCalledWith(expect.objectContaining({ album: 'album-1' }));
    });

    it('falls back to the client-sent fields only when the Discogs lookup itself fails', async () => {
        vi.mocked(fetchByReleaseId).mockResolvedValue(null);

        await addToCollection(mockReq({
            discogsId: 999, title: 'Client Title', artist: 'Client Artist', year: '2001',
            thumb: '', cover_image: '', format: { name: 'Vinyl', descriptions: [], text: '' },
        }), mockRes());

        expect(upsertAlbumFromDiscogs).not.toHaveBeenCalled();
        expect(vi.mocked(Album)).toHaveBeenCalledWith(expect.objectContaining({ title: 'Client Title', artist: 'Client Artist' }));
        expect(CollectionItem).toHaveBeenCalled();
    });
});
