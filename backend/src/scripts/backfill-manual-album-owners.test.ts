import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const sharedAlbum = {
    _id: 'album-1',
    isManual: true,
    title: 'Live at Home',
    artist: 'Local Band',
    user: undefined as string | undefined,
    save: vi.fn(async () => undefined),
    toObject: () => ({ _id: 'album-1', isManual: true, title: 'Live at Home', artist: 'Local Band' }),
};

const orphanAlbum = {
    _id: 'album-orphan',
    isManual: true,
    title: 'Nobody Owns This',
    artist: 'Ghost',
    user: undefined as string | undefined,
    save: vi.fn(async () => undefined),
    toObject: () => ({}),
};

vi.mock('../models/Album', () => ({
    default: Object.assign(
        vi.fn(function (this: Record<string, unknown>, data: Record<string, unknown>) {
            Object.assign(this, data, { _id: data._id ?? 'clone-id', save: vi.fn(async () => undefined) });
        }),
        { find: vi.fn() }
    ),
}));
vi.mock('../models/CollectionItem', () => ({
    default: { find: vi.fn(), updateMany: vi.fn() },
}));

import Album from '../models/Album';
import CollectionItem from '../models/CollectionItem';
import { backfillManualAlbumOwners } from './backfill-manual-album-owners';

describe('backfillManualAlbumOwners', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        sharedAlbum.user = undefined;
        sharedAlbum.save.mockClear();
        orphanAlbum.save.mockClear();
    });

    it('assigns the single owner of an album only one user references', async () => {
        vi.mocked(Album.find).mockResolvedValue([sharedAlbum] as never);
        vi.mocked(CollectionItem.find).mockReturnValue({
            sort: vi.fn().mockResolvedValue([{ user: 'user-A', addedAt: new Date('2026-01-01') }]),
        } as never);

        await backfillManualAlbumOwners();

        expect(sharedAlbum.user).toBe('user-A');
        expect(sharedAlbum.save).toHaveBeenCalledTimes(1);
        expect(CollectionItem.updateMany).not.toHaveBeenCalled();
    });

    it('leaves an ownerless album with no collection items untouched', async () => {
        vi.mocked(Album.find).mockResolvedValue([orphanAlbum] as never);
        vi.mocked(CollectionItem.find).mockReturnValue({ sort: vi.fn().mockResolvedValue([]) } as never);

        await backfillManualAlbumOwners();

        expect(orphanAlbum.save).not.toHaveBeenCalled();
    });

    it('keeps the earliest owner on the original document and clones it for every other owner', async () => {
        vi.mocked(Album.find).mockResolvedValue([sharedAlbum] as never);
        vi.mocked(CollectionItem.find).mockReturnValue({
            sort: vi.fn().mockResolvedValue([
                { user: 'user-A', addedAt: new Date('2026-01-01') },
                { user: 'user-B', addedAt: new Date('2026-02-01') },
            ]),
        } as never);

        await backfillManualAlbumOwners();

        expect(sharedAlbum.user).toBe('user-A');
        expect(sharedAlbum.save).toHaveBeenCalledTimes(1);
        expect(vi.mocked(Album)).toHaveBeenCalledWith(expect.objectContaining({ title: 'Live at Home', artist: 'Local Band', user: 'user-B' }));
        expect(CollectionItem.updateMany).toHaveBeenCalledWith(
            { album: 'album-1', user: 'user-B' },
            { $set: { album: expect.anything() } }
        );
    });
});
