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
            [2, 'album', ['Vinyl', '7"']],
            [3, 'album', ['7"', 'Ltd', 'Pic']]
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

    it.each([
        ['album', '5", Single'], ['album', '7"'], ['album', '8", Flexi'], ['album', '9"'], ['album', '10"'],
        ['album', '12", Maxi'], ['album', '6½", S/Sided'],
        ['other', '7", Promo'], ['other', '12", Smplr'], ['other', '7", TP'], ['other', '7", W/Lbl'], ['other', '7", Unofficial'],
        ['other', 'CD, Single'], ['other', 'Cass'], ['other', 'CDr']
    ])('counts a masterless release as %s when tagged %s', async (category, format) => {
        // The artist id is the cache key, so each case needs its own.
        const id = `8000-${format}`;
        get.mockImplementation(async (url: string) => {
            if (url.endsWith(`/artists/${id}`)) return { data: { name: 'A', images: [] } };
            if (url.endsWith('/releases')) {
                return { data: { pagination: { pages: 1 }, releases: [{ id: 1, type: 'release', role: 'Main', title: 'T', year: 2000, thumb: '', format }] } };
            }
            return { data: { pagination: { pages: 1 }, results: [] } };
        });

        expect((await getArtistReleases(id)).albums[0].category).toBe(category);
    });
});
