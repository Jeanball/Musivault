import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('axios', async (importOriginal) => {
    const actual = await importOriginal<typeof import('axios')>();
    return { ...actual, default: { ...actual.default, get } };
});
vi.mock('../config/logger.config', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { getArtistReleases } from './discogs.service';

describe('getArtistReleases, formats', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv('DISCOGS_KEY', 'k');
        vi.stubEnv('DISCOGS_SECRET', 's');
    });

    it('tells the LP master from the 7" master of the same title, and keeps each one\'s format tags', async () => {
        get.mockImplementation(async (url: string) => {
            if (url.endsWith('/artists/7001')) return { data: { name: 'Kill Your Idols', images: [] } };
            if (url.endsWith('/artists/7001/releases')) {
                return { data: { pagination: { pages: 1 }, releases: [
                    { id: 1, type: 'master', role: 'Main', title: 'Funeral For A Feeling', year: 2001, thumb: '' },
                    { id: 2, type: 'master', role: 'Main', title: 'Funeral For A Feeling', year: 2001, thumb: '' },
                    { id: 3, type: 'release', role: 'Main', title: 'Bipolar Hardcore Split 7 Inch', year: 2007, thumb: '', format: '7", Ltd, Pic' }
                ] } };
            }
            return { data: { pagination: { pages: 1 }, results: [
                { id: 1, format: ['Vinyl', 'LP', 'Album'] },
                { id: 2, format: ['Vinyl', '7"'] }
            ] } };
        });

        const { albums } = await getArtistReleases('7001');

        expect(albums.map(a => [a.id, a.category, a.formats])).toEqual(expect.arrayContaining([
            [1, 'album', ['Vinyl', 'LP', 'Album']],
            [2, 'other', ['Vinyl', '7"']],
            [3, 'other', ['7"', 'Ltd', 'Pic']]
        ]));
        expect(albums).toHaveLength(3);
    });

    it('keeps a 7" and an LP of the same title apart even when both are shown, and still drops a true duplicate', async () => {
        get.mockImplementation(async (url: string) => {
            if (url.endsWith('/artists/7002')) return { data: { name: 'Kill Your Idols', images: [] } };
            if (url.endsWith('/artists/7002/releases')) {
                return { data: { pagination: { pages: 1 }, releases: [1, 2, 3].map(id => (
                    { id, type: 'master', role: 'Main', title: 'Funeral For A Feeling', year: 2001, thumb: '' }
                )) } };
            }
            return { data: { pagination: { pages: 1 }, results: [
                { id: 1, format: ['Vinyl', 'LP', 'Album'] },
                { id: 2, format: ['Vinyl', '7"', 'EP'] },
                { id: 3, format: ['CD', 'Album'] }
            ] } };
        });

        const { albums } = await getArtistReleases('7002');

        expect(albums.map(a => a.id).sort()).toEqual([1, 2]);
    });
});
