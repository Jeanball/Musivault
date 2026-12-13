import { beforeEach, describe, expect, it, vi } from 'vitest';

const { discogsRequest } = vi.hoisted(() => ({ discogsRequest: vi.fn() }));

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../utils/discogs.utils', async importOriginal => ({
    ...(await importOriginal<typeof import('../utils/discogs.utils')>()),
    discogsRequest
}));

import { getReleaseDetails } from './discogs.service';

describe('getReleaseDetails', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('returns what the release page shows: label with catalogue number, country, release date and tracklist', async () => {
        discogsRequest.mockResolvedValue({
            id: 2599187, master_id: 25108, title: 'World Painted Blood', artists: [{ name: 'Slayer' }], year: '2009',
            country: 'US', released: '2009-11-03',
            images: [{ type: 'primary', uri: 'cover.jpg' }],
            formats: [{ name: 'Vinyl', descriptions: ['LP', 'Album'], text: 'Gatefold' }],
            genres: ['Rock'], styles: ['Thrash'],
            tracklist: [{ position: 'A1', title: 'World Painted Blood', duration: '5:39' }],
            labels: [{ id: 5, name: 'American Recordings', catno: '2-519 05' }]
        });

        const release = await getReleaseDetails('2599187');

        expect(release).toMatchObject({
            discogsId: 2599187, country: 'US', released: '2009-11-03',
            labels: [{ discogsId: 5, name: 'American Recordings', catno: '2-519 05' }],
            tracklist: [{ position: 'A1', title: 'World Painted Blood', duration: '5:39', artist: '' }]
        });
    });

    it('gives empty strings, not undefined, when Discogs has no country or release date', async () => {
        discogsRequest.mockResolvedValue({ id: 1, title: 'Untitled', artists: [{ name: 'Someone' }], year: '1999', images: [], formats: [] });

        const release = await getReleaseDetails('1');

        expect(release.country).toBe('');
        expect(release.released).toBe('');
    });
});

describe('getReleaseDetails cache', () => {
    const response = (id: number) => ({ id, title: `Release ${id}`, artists: [{ name: 'Someone' }], year: '1999', images: [], formats: [] });

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('asks Discogs once for a release looked at again, so browsing back and forth costs nothing', async () => {
        discogsRequest.mockResolvedValue(response(101));

        const first = await getReleaseDetails('101');
        const second = await getReleaseDetails('101');

        expect(second).toBe(first);
        expect(discogsRequest).toHaveBeenCalledTimes(1);
    });

    it('shares one request between calls made at the same time', async () => {
        discogsRequest.mockResolvedValue(response(102));

        await Promise.all([getReleaseDetails('102'), getReleaseDetails('102'), getReleaseDetails('102')]);

        expect(discogsRequest).toHaveBeenCalledTimes(1);
    });

    it('keeps releases apart', async () => {
        discogsRequest.mockImplementation(async (endpoint: string) => response(Number(endpoint.split('/').pop())));

        expect((await getReleaseDetails('103')).title).toBe('Release 103');
        expect((await getReleaseDetails('104')).title).toBe('Release 104');
        expect(discogsRequest).toHaveBeenCalledTimes(2);
    });

    it('does not keep a failure: the next call asks Discogs again', async () => {
        discogsRequest.mockRejectedValueOnce(new Error('429'));
        discogsRequest.mockResolvedValueOnce(response(105));

        await expect(getReleaseDetails('105')).rejects.toThrow('429');
        expect((await getReleaseDetails('105')).title).toBe('Release 105');
        expect(discogsRequest).toHaveBeenCalledTimes(2);
    });

    it('asks again once the hour is over', async () => {
        vi.useFakeTimers();
        try {
            discogsRequest.mockResolvedValue(response(106));

            await getReleaseDetails('106');
            vi.advanceTimersByTime(60 * 60 * 1000 + 1);
            await getReleaseDetails('106');

            expect(discogsRequest).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });
});
