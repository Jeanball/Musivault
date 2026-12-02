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
});
