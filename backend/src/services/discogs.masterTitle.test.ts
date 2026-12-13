import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('axios', async (importOriginal) => {
    const actual = await importOriginal<typeof import('axios')>();
    return { ...actual, default: { ...actual.default, get } };
});
vi.mock('../config/logger.config', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { getMasterVersions } from './discogs.service';

describe('getMasterVersions', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv('DISCOGS_KEY', 'k');
        vi.stubEnv('DISCOGS_SECRET', 's');
    });

    it('keeps a " - " inside the master title', async () => {
        get.mockImplementation(async (url: string) =>
            url.endsWith('/versions')
                ? { data: { versions: [], pagination: { pages: 1 } } }
                : { data: { title: "12 Inch L.P. Hardcore Circa '96 - '97", artists: [{ name: 'Kill Your Idols' }], images: [] } }
        );

        const result = await getMasterVersions('9001');

        expect(result.masterTitle).toBe("12 Inch L.P. Hardcore Circa '96 - '97");
    });

    it('returns the master artists apart from the title, without the "(n)" suffix', async () => {
        get.mockImplementation(async (url: string) =>
            url.endsWith('/versions')
                ? { data: { versions: [], pagination: { pages: 1 } } }
                : { data: { title: 'Split', artists: [{ name: 'Bane (2)' }, { name: 'Grade' }], images: [] } }
        );

        expect((await getMasterVersions('9002')).masterArtist).toBe('Bane, Grade');
    });

    it('returns an empty artist when Discogs lists none', async () => {
        get.mockImplementation(async (url: string) =>
            url.endsWith('/versions')
                ? { data: { versions: [], pagination: { pages: 1 } } }
                : { data: { title: 'Untitled', images: [] } }
        );

        expect((await getMasterVersions('9003')).masterArtist).toBe('');
    });

    it('returns every version with its catalogue number, empty when Discogs gives none', async () => {
        get.mockImplementation(async (url: string) =>
            url.endsWith('/versions')
                ? { data: { versions: [
                    { id: 1, title: 'T', format: 'LP', label: 'L', country: 'US', released: '2009', catno: 'ABC-1', major_formats: ['Vinyl'] },
                    { id: 2, title: 'T', format: 'LP', label: 'L', country: 'US', released: '2009', major_formats: ['Vinyl'] }
                ], pagination: { pages: 1 } } }
                : { data: { title: 'T', artists: [], images: [] } }
        );

        const { versions } = await getMasterVersions('9004');

        expect(versions.map(v => [v.id, v.catno])).toEqual([[1, 'ABC-1'], [2, '']]);
    });
});
