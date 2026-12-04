import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Request, Response } from 'express';

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../services/discogs.service', () => ({
    getArtistReleases: vi.fn(async () => ({})),
    getReleaseDetails: vi.fn(async () => ({})),
    getLabelDetails: vi.fn(async () => ({ name: 'Label' })),
    getLabelByName: vi.fn(async () => ({ name: 'Label' })),
    getMasterVersions: vi.fn(async () => ({})),
    lookupByReference: vi.fn(async () => []),
}));

import * as discogsService from '../services/discogs.service';
import {
    getArtistReleases,
    getLabelInfo,
    getMasterVersions,
    getReleaseDetails,
    lookupByReference,
} from './discogs.controller';

const mockRes = () => {
    const res: Partial<Response> = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    return res as Response;
};

describe('discogs.controller: id validation (A-19)', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects a non-integer artistId before calling Discogs', async () => {
        const res = mockRes();
        await getArtistReleases({ params: { artistId: '../../oauth/identity' }, query: {} } as unknown as Request, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(discogsService.getArtistReleases).not.toHaveBeenCalled();
    });

    it('accepts a plain positive integer artistId', async () => {
        const res = mockRes();
        await getArtistReleases({ params: { artistId: '123' }, query: {} } as unknown as Request, res);
        expect(discogsService.getArtistReleases).toHaveBeenCalledWith('123', 'year', 'desc');
    });

    it('rejects a non-integer releaseId', async () => {
        const res = mockRes();
        await getReleaseDetails({ params: { releaseId: '123;rm' } } as unknown as Request, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(discogsService.getReleaseDetails).not.toHaveBeenCalled();
    });

    it('rejects a non-integer label id but still allows a name lookup', async () => {
        const res = mockRes();
        await getLabelInfo({ query: { id: 'not-a-number' } } as unknown as Request, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(discogsService.getLabelDetails).not.toHaveBeenCalled();

        const res2 = mockRes();
        await getLabelInfo({ query: { name: 'Blue Note' } } as unknown as Request, res2);
        expect(discogsService.getLabelByName).toHaveBeenCalledWith('Blue Note');
    });

    it('rejects a non-integer masterId', async () => {
        const res = mockRes();
        await getMasterVersions({ params: { masterId: '0x10' } } as unknown as Request, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(discogsService.getMasterVersions).not.toHaveBeenCalled();
    });

    it('rejects a non-integer ref for a discogsId lookup, but allows one for a catno lookup', async () => {
        const res = mockRes();
        await lookupByReference({ query: { ref: 'abc', type: 'discogsId' } } as unknown as Request, res);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(discogsService.lookupByReference).not.toHaveBeenCalled();

        const res2 = mockRes();
        await lookupByReference({ query: { ref: 'ABC-123', type: 'catno' } } as unknown as Request, res2);
        expect(discogsService.lookupByReference).toHaveBeenCalledWith('ABC-123', 'catno');
    });
});
