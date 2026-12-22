import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Request, Response } from 'express';

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/oidc.config', () => ({
    isOIDCEnabled: vi.fn(() => true),
    getOIDCConfig: vi.fn(async () => ({})),
    getOIDCRedirectUri: vi.fn(() => 'http://localhost:5001/api/auth/oidc/callback'),
}));
vi.mock('../utils/token.utils', () => ({ generateToken: vi.fn(() => 'signed-jwt') }));
vi.mock('openid-client', () => ({
    randomPKCECodeVerifier: vi.fn(() => 'verifier'),
    calculatePKCECodeChallenge: vi.fn(async () => 'challenge'),
    randomState: vi.fn(() => 'state-1'),
    randomNonce: vi.fn(() => 'nonce-1'),
    buildAuthorizationUrl: vi.fn(() => new URL('https://idp.example/authorize?state=state-1')),
    authorizationCodeGrant: vi.fn(),
}));
vi.mock('../models/User', () => ({
    default: Object.assign(
        vi.fn(function (this: Record<string, unknown>, data: Record<string, unknown>) {
            Object.assign(this, data, { id: 'new-user-id', save: vi.fn(async () => undefined) });
        }),
        { findOne: vi.fn() }
    ),
}));

import * as client from 'openid-client';
import User from '../models/User';
import { initiateOIDCLogin, handleOIDCCallback } from './oidc.controller';

const mockRes = () => {
    const res: Partial<Response> = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    res.cookie = vi.fn().mockReturnValue(res);
    res.redirect = vi.fn().mockReturnValue(res);
    return res as Response;
};

/** Seeds the module's pending-state map by driving a real initiateOIDCLogin call. */
async function seedPendingState() {
    await initiateOIDCLogin({ query: {} } as unknown as Request, mockRes());
}

describe('handleOIDCCallback: linking a local account (A-5)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('clears the local password when an existing local account is linked to OIDC', async () => {
        await seedPendingState();
        const existingLocalUser = {
            authProvider: 'local' as const,
            password: 'bcrypt-hash-of-a-password-the-attacker-chose',
            displayName: 'Old Name',
            id: 'victim-user-id',
            save: vi.fn(async () => undefined),
        };
        vi.mocked(User.findOne).mockResolvedValue(existingLocalUser as never);
        vi.mocked(client.authorizationCodeGrant).mockResolvedValue({
            claims: () => ({ sub: 'victim-sub', email: 'victim@example.com', preferred_username: 'victim', name: 'Victim' }),
        } as never);

        const res = mockRes();
        await handleOIDCCallback({ query: { state: 'state-1', code: 'abc' } } as unknown as Request, res);

        expect(existingLocalUser.authProvider).toBe('oidc');
        expect(existingLocalUser.password).toBeUndefined();
        expect(existingLocalUser.save).toHaveBeenCalledTimes(1);
        expect(res.redirect).toHaveBeenCalled();
    });

    it('does not touch the password of an account that was already an OIDC account', async () => {
        await seedPendingState();
        const existingOidcUser = {
            authProvider: 'oidc' as const,
            password: undefined,
            displayName: 'Victim',
            id: 'victim-user-id',
            save: vi.fn(async () => undefined),
        };
        vi.mocked(User.findOne).mockResolvedValue(existingOidcUser as never);
        vi.mocked(client.authorizationCodeGrant).mockResolvedValue({
            claims: () => ({ sub: 'victim-sub', email: 'victim@example.com' }),
        } as never);

        await handleOIDCCallback({ query: { state: 'state-1', code: 'abc' } } as unknown as Request, mockRes());

        expect(existingOidcUser.password).toBeUndefined();
        expect(existingOidcUser.save).toHaveBeenCalledTimes(1);
    });

    it('purges a leftover password hash from an account already marked as OIDC', async () => {
        await seedPendingState();
        const legacyLinkedUser: {
            authProvider: 'oidc';
            password: string | undefined;
            displayName: string;
            id: string;
            save: ReturnType<typeof vi.fn>;
        } = {
            authProvider: 'oidc',
            password: 'stale-bcrypt-hash-from-before-A-5',
            displayName: 'Legacy',
            id: 'legacy-user-id',
            save: vi.fn(async () => undefined),
        };
        vi.mocked(User.findOne).mockResolvedValue(legacyLinkedUser as never);
        vi.mocked(client.authorizationCodeGrant).mockResolvedValue({
            claims: () => ({ sub: 'legacy-sub', email: 'legacy@example.com', name: 'Legacy' }),
        } as never);

        await handleOIDCCallback({ query: { state: 'state-1', code: 'abc' } } as unknown as Request, mockRes());

        expect(legacyLinkedUser.password).toBeUndefined();
        expect(legacyLinkedUser.save).toHaveBeenCalledTimes(1);
    });
});
