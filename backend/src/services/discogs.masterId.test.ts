import { describe, expect, it, vi } from 'vitest';
import { mapReleaseToAlbumFields, mapReleaseToAlbumUpdate } from './discogs.service';
import type { DiscogsReleaseResponse } from '../types/discogs.types';

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

describe('the master id of a release', () => {
    const release = (master_id?: number) => ({ id: 1, master_id, title: 'T' }) as DiscogsReleaseResponse;
    const current = { artist: 'A', year: '1990', cover_image: '', thumb: '', genres: [], styles: [] };

    it('is stored with the album, on add, rematch and refresh', () => {
        expect(mapReleaseToAlbumFields(release(73592)).masterId).toBe(73592);
        expect(mapReleaseToAlbumUpdate(release(73592), current).masterId).toBe(73592);
    });

    it('is left out when the release has none', () => {
        expect(mapReleaseToAlbumFields(release(0)).masterId).toBeUndefined();
        expect(mapReleaseToAlbumFields(release()).masterId).toBeUndefined();
    });
});
