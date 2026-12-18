import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get, logger } = vi.hoisted(() => ({
    get: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('axios', () => ({ default: { get, isAxiosError: () => false } }));
vi.mock('../config/logger.config', () => ({ logger }));
vi.mock('../utils/discogs.utils', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../utils/discogs.utils')>();
    return { ...actual, delay: vi.fn(async () => undefined) };
});

import { searchByArtistAlbum, searchByCatalogNumber } from './discogs.service';

interface Hit { id: number; title: string; year?: string; thumb: string; type: string; format?: string[] }

const hit = (id: number, title: string, format: string[], type = 'release', year = '1991'): Hit =>
    ({ id, title, year, thumb: '', type, format });

/** Answer the Discogs calls the import makes: master search, release search, and a master's main release. */
function discogs(options: { masters?: Hit[]; releases?: Hit[]; mainRelease?: Record<number, number> }) {
    get.mockImplementation(async (url: string, config?: { params?: Record<string, string> }) => {
        if (url.includes('/database/search')) {
            const type = config?.params?.type;
            return { data: { results: (type === 'master' ? options.masters : options.releases) ?? [] } };
        }
        const masterId = Number(url.split('/masters/')[1]);
        return { data: { main_release: options.mainRelease?.[masterId] ?? masterId * 10 } };
    });
}

const searchedUrls = () => get.mock.calls.map(call => call[0] as string);
const releaseSearches = () => get.mock.calls.filter(call => call[1]?.params?.type === 'release');

describe('import matching: format and official pressings', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv('DISCOGS_KEY', 'key');
        vi.stubEnv('DISCOGS_SECRET', 'secret');
    });

    describe('release search (no master)', () => {
        it('prefers a regular pressing to a promo that comes first', async () => {
            discogs({ releases: [
                hit(1, 'Pink Floyd - The Dark Side Of The Moon', ['Vinyl', '7"', 'EP', 'Promo']),
                hit(2, 'Pink Floyd - The Dark Side Of The Moon', ['Vinyl', 'LP', 'Album']),
            ] });

            const found = await searchByArtistAlbum('Pink Floyd', 'The Dark Side Of The Moon');

            expect(found?.discogsId).toBe(2);
        });

        it('finds nothing when only a promo matches: a promo is never guessed from a title', async () => {
            discogs({ releases: [hit(1, 'Pink Floyd - The Dark Side Of The Moon', ['Vinyl', '7"', 'Promo'])] });

            expect(await searchByArtistAlbum('Pink Floyd', 'The Dark Side Of The Moon')).toBeNull();
            expect(await searchByArtistAlbum('Pink Floyd', 'The Dark Side Of The Moon', undefined, 'Vinyl')).toBeNull();
        });

        it('gives a row that names the promo the promo', async () => {
            discogs({ releases: [
                hit(2, 'Pink Floyd - The Dark Side Of The Moon', ['Vinyl', 'LP', 'Album']),
                hit(1, 'Pink Floyd - The Dark Side Of The Moon', ['Vinyl', 'LP', 'Album', 'Promo']),
            ] });

            expect((await searchByArtistAlbum('Pink Floyd', 'The Dark Side Of The Moon', undefined, 'Vinyl, Promo'))?.discogsId).toBe(1);
            expect((await searchByArtistAlbum('Pink Floyd', 'The Dark Side Of The Moon', undefined, 'Vinyl'))?.discogsId).toBe(2);
        });

        it('gives a row that names an unofficial LP the unofficial LP, and any other row the regular one', async () => {
            discogs({ releases: [
                hit(1, 'Nirvana - Nevermind', ['Vinyl', 'LP', 'Album', 'Unofficial Release']),
                hit(2, 'Nirvana - Nevermind', ['Vinyl', 'LP', 'Album']),
            ] });

            expect((await searchByArtistAlbum('Nirvana', 'Nevermind', undefined, 'Vinyl, LP, Unofficial Release'))?.discogsId).toBe(1);
            expect((await searchByArtistAlbum('Nirvana', 'Nevermind', undefined, 'Vinyl, LP'))?.discogsId).toBe(2);
        });

        it.each([
            ['Vinyl', 2],
            ['CD', 1],
            ['Cassette', 3],
        ])('a %s row gets the release of that format', async (format, expectedId) => {
            discogs({ releases: [
                hit(1, 'Nirvana - Nevermind', ['CD', 'Album']),
                hit(2, 'Nirvana - Nevermind', ['Vinyl', 'LP', 'Album']),
                hit(3, 'Nirvana - Nevermind', ['Cassette', 'Album']),
            ] });

            expect((await searchByArtistAlbum('Nirvana', 'Nevermind', undefined, format))?.discogsId).toBe(expectedId);
        });

        it('a 7" row gets the 7" and not the CD single', async () => {
            discogs({ releases: [
                hit(1, 'Nirvana - Smells Like Teen Spirit', ['CD', 'Maxi-Single']),
                hit(2, 'Nirvana - Smells Like Teen Spirit', ['Vinyl', '7"', '45 RPM', 'Single']),
            ] });

            expect((await searchByArtistAlbum('Nirvana', 'Smells Like Teen Spirit', undefined, '7"'))?.discogsId).toBe(2);
        });

        it('keeps the first hit when the row names no format', async () => {
            discogs({ releases: [
                hit(1, 'Nirvana - Nevermind', ['CD', 'Album']),
                hit(2, 'Nirvana - Nevermind', ['Vinyl', 'LP', 'Album']),
            ] });

            expect((await searchByArtistAlbum('Nirvana', 'Nevermind'))?.discogsId).toBe(1);
        });
    });

    describe('master search', () => {
        it('takes the main release of a master that is the format asked for, with no release search', async () => {
            discogs({ masters: [hit(13814, 'Nirvana - Nevermind', ['Vinyl', 'LP', 'Album'], 'master')], mainRelease: { 13814: 1813006 } });

            const found = await searchByArtistAlbum('Nirvana', 'Nevermind', undefined, 'Vinyl');

            expect(found?.discogsId).toBe(1813006);
            expect(releaseSearches()).toHaveLength(0);
        });

        it('looks for a release of the format when the master is a DVD, and uses it', async () => {
            discogs({
                masters: [hit(204840, 'Nirvana - Nevermind', ['DVD', 'NTSC', 'DVD-Video'], 'master', '2004')],
                releases: [hit(1813006, 'Nirvana - Nevermind', ['Vinyl', 'LP', 'Album'])],
                mainRelease: { 204840: 3270779 },
            });

            const found = await searchByArtistAlbum('Nirvana', 'Nevermind', undefined, 'Vinyl');

            expect(found?.discogsId).toBe(1813006);
            expect(releaseSearches()[0][1].params.format).toBe('vinyl');
            expect(searchedUrls().some(url => url.includes('/masters/'))).toBe(false);
        });

        it('keeps the master main release when no release of the format exists', async () => {
            discogs({
                masters: [hit(204840, 'Nirvana - Nevermind', ['DVD', 'NTSC', 'DVD-Video'], 'master', '2004')],
                releases: [],
                mainRelease: { 204840: 3270779 },
            });

            expect((await searchByArtistAlbum('Nirvana', 'Nevermind', undefined, 'Cassette'))?.discogsId).toBe(3270779);
        });

        it('keeps the master main release when the row names no format, as before', async () => {
            discogs({
                masters: [hit(204840, 'Nirvana - Nevermind', ['DVD', 'NTSC', 'DVD-Video'], 'master', '2004')],
                mainRelease: { 204840: 3270779 },
            });

            const found = await searchByArtistAlbum('Nirvana', 'Nevermind');

            expect(found?.discogsId).toBe(3270779);
            expect(releaseSearches()).toHaveLength(0);
        });

        it('does not let another album of the right format beat the right album', async () => {
            discogs({
                masters: [
                    hit(1, 'Nirvana - Nevermind', ['Vinyl', 'LP', 'Album'], 'master'),
                    hit(2, 'Nirvana - Something Else Entirely', ['CD', 'Album'], 'master'),
                ],
                releases: [hit(30, 'Nirvana - Nevermind', ['CD', 'Album'])],
            });

            expect((await searchByArtistAlbum('Nirvana', 'Nevermind', undefined, 'CD'))?.discogsId).toBe(30);
        });

        it('prefers the real band to a tribute act whose name contains it, even when only the tribute is the right format', async () => {
            discogs({
                masters: [
                    hit(1, 'The Australian Pink Floyd Show - The Dark Side Of The Moon Live', ['CD', 'Album'], 'master', '2004'),
                    hit(2, 'Pink Floyd - The Dark Side Of The Moon', ['Vinyl', 'LP', 'Album'], 'master', '1973'),
                ],
                releases: [hit(50, 'Pink Floyd - The Dark Side Of The Moon', ['CD', 'Album', 'Reissue'])],
            });

            expect((await searchByArtistAlbum('Pink Floyd', 'The Dark Side Of The Moon', undefined, 'CD'))?.discogsId).toBe(50);
        });

        it('leaves out an unofficial master even when it is the right format', async () => {
            discogs({
                masters: [
                    hit(10, 'Nirvana - Nevermind Demos', ['Cassette', 'Album', 'Unofficial Release'], 'master'),
                    hit(11, 'Nirvana - Nevermind', ['Vinyl', 'LP', 'Album'], 'master'),
                ],
                releases: [hit(40, 'Nirvana - Nevermind', ['Cassette', 'Album'])],
            });

            expect((await searchByArtistAlbum('Nirvana', 'Nevermind', undefined, 'Cassette'))?.discogsId).toBe(40);
        });
    });

    describe('catalogue number search', () => {
        it('prefers a row of that format, and a regular pressing to a promo with the same number', async () => {
            discogs({ releases: [
                hit(1, 'Obituary - Cause Of Death', ['Vinyl', 'LP', 'Promo']),
                hit(2, 'Obituary - Cause Of Death', ['CD', 'Album']),
                hit(3, 'Obituary - Cause Of Death', ['Vinyl', 'LP', 'Album']),
            ] });

            expect((await searchByCatalogNumber('RR 1', 'Obituary', 'Cause Of Death'))?.discogsId).toBe(2);
            expect((await searchByCatalogNumber('RR 1', 'Obituary', 'Cause Of Death', 'Vinyl'))?.discogsId).toBe(3);
        });

        it('keeps a promo when it is the pressing the number names', async () => {
            discogs({ releases: [hit(1, 'Obituary - Cause Of Death', ['Vinyl', 'LP', 'Promo'])] });

            expect((await searchByCatalogNumber('PROMO 1', 'Obituary', 'Cause Of Death'))?.discogsId).toBe(1);
        });
    });
});
