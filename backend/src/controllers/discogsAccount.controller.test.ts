import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';

const { findById } = vi.hoisted(() => ({ findById: vi.fn() }));

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/User', () => ({ default: { findById } }));

import { getDiscogsAccount } from './discogsAccount.controller';

async function respond(user: unknown) {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await getDiscogsAccount({ user } as Request, res as unknown as Response);
    return res;
}

describe('getDiscogsAccount', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        findById.mockReset();
    });

    it('says why Discogs is unavailable to a member when ENCRYPTION_KEY is not set, without reading the user or the setup', async () => {
        vi.stubEnv('ENCRYPTION_KEY', '');
        vi.stubEnv('DISCOGS_PAT', 'a-token');
        const res = await respond({ _id: 'u1', isAdmin: false });
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({ available: false, reason: 'noEncryptionKey' });
        expect(findById).not.toHaveBeenCalled();
    });

    it('tells an administrator which of the other Discogs variables are set, never their values', async () => {
        vi.stubEnv('ENCRYPTION_KEY', '');
        vi.stubEnv('DISCOGS_KEY', 'k');
        vi.stubEnv('DISCOGS_SECRET', 's');
        vi.stubEnv('DISCOGS_PAT', '');
        const res = await respond({ _id: 'u1', isAdmin: true });
        expect(res.json).toHaveBeenCalledWith({ available: false, reason: 'noEncryptionKey', setup: { apiKey: true, serverToken: false } });
    });

    it('needs both the key and the secret to count the API key as set', async () => {
        vi.stubEnv('ENCRYPTION_KEY', '');
        vi.stubEnv('DISCOGS_KEY', 'k');
        vi.stubEnv('DISCOGS_SECRET', '');
        vi.stubEnv('DISCOGS_PAT', 'a-token');
        const res = await respond({ _id: 'u1', isAdmin: true });
        expect(res.json).toHaveBeenCalledWith({ available: false, reason: 'noEncryptionKey', setup: { apiKey: false, serverToken: true } });
    });

    it('rejects an unauthenticated caller', async () => {
        const res = await respond(undefined);
        expect(res.status).toHaveBeenCalledWith(401);
    });
});
