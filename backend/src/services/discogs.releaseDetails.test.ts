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
