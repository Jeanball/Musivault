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
                : { data: { title: "12 Inch L.P. Hardcore Circa '96 - '97", images: [] } }
        );

        const result = await getMasterVersions('9001');

        expect(result.masterTitle).toBe("12 Inch L.P. Hardcore Circa '96 - '97");
    });
});
