import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAuthConfig, loginUser, signupUser } from './auth.controller';
import User from '../models/User';
import { audit } from '../services/audit.service';
import { isLocalAuthEnabled, isSignupEnabled } from '../config/auth.config';
import bcrypt from 'bcryptjs';

vi.mock('bcryptjs', async importOriginal => ({
    default: { ...(await importOriginal<typeof import('bcryptjs')>()).default, compare: vi.fn().mockResolvedValue(false) },
}));
vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/auth.config', () => ({ isLocalAuthEnabled: vi.fn(() => true), isSignupEnabled: vi.fn(() => true) }));
vi.mock('../config/oidc.config', () => ({ isOIDCEnabled: vi.fn(() => false) }));
vi.mock('../utils/token.utils', () => ({ generateToken: vi.fn(() => 'token') }));
vi.mock('../services/audit.service', async importOriginal => ({ ...(await importOriginal<typeof import('../services/audit.service')>()), audit: vi.fn() }));
vi.mock('../models/User', () => {
    const model = vi.fn(function (this: Record<string, unknown>, data: Record<string, unknown>) {
        Object.assign(this, data, { _id: 'new-id', id: 'new-id', save: vi.fn().mockResolvedValue(undefined) });
    });
    Object.assign(model, { findOne: vi.fn() });
    return { default: model };
});

const response = () => {
    const res = { status: vi.fn(), json: vi.fn(), cookie: vi.fn() };
    res.status.mockReturnValue(res);
    return res;
};
const sam = (comparePassword: boolean, authProvider: 'local' | 'oidc' = 'local') => ({
    _id: 'u1', id: 'u1', username: 'sam', email: 'sam@example.com', isAdmin: false, authProvider,
    comparePassword: vi.fn().mockResolvedValue(comparePassword), save: vi.fn().mockResolvedValue(undefined),
});
const login = (body: Record<string, unknown>) => {
    const res = response();
    return loginUser({ body, ip: '203.0.113.7' } as never, res as never).then(() => res);
};

describe('login auditing', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(isLocalAuthEnabled).mockReturnValue(true);
    });

    it('records a successful login with the account that signed in', async () => {
        vi.mocked(User.findOne).mockResolvedValue(sam(true) as never);

        const res = await login({ identifier: 'sam', password: 'secret1' });

        expect(res.status).toHaveBeenCalledWith(200);
        expect(audit).toHaveBeenCalledWith(expect.anything(), { action: 'login', outcome: 'success', actor: { id: 'u1', username: 'sam' } });
    });

    it('records a wrong password against the account it was tried on', async () => {
        vi.mocked(User.findOne).mockResolvedValue(sam(false) as never);

        const res = await login({ identifier: 'sam', password: 'nope' });

        expect(res.status).toHaveBeenCalledWith(401);
        expect(audit).toHaveBeenCalledWith(expect.anything(), {
            action: 'login', outcome: 'failure', reason: 'wrong_password', target: { id: 'u1', username: 'sam' },
        });
    });

    it('records an unknown user without what was typed, which may be a password', async () => {
        vi.mocked(User.findOne).mockResolvedValue(null as never);

        const res = await login({ identifier: 'hunter2-typed-in-the-wrong-box', password: 'x' });

        expect(res.status).toHaveBeenCalledWith(401);
        expect(audit).toHaveBeenCalledTimes(1);
        const event = vi.mocked(audit).mock.calls[0][1];
        expect(event).toMatchObject({ action: 'login', outcome: 'failure', reason: 'unknown_user' });
        expect(JSON.stringify(event)).not.toContain('hunter2');
    });

    it('does not record a request that is missing a field: that is not an attempt', async () => {
        const res = await login({ identifier: 'sam' });

        expect(res.status).toHaveBeenCalledWith(400);
        expect(audit).not.toHaveBeenCalled();
    });

    it('rejects a non-string password with 400 instead of letting it reach bcrypt (black-box F)', async () => {
        const res = await login({ identifier: 'sam', password: { $ne: null } });

        expect(res.status).toHaveBeenCalledWith(400);
        expect(User.findOne).not.toHaveBeenCalled();
    });

    it('rejects a non-string identifier with 400 instead of letting it reach the query (black-box F)', async () => {
        const res = await login({ identifier: { $gt: '' }, password: 'x' });

        expect(res.status).toHaveBeenCalledWith(400);
        expect(User.findOne).not.toHaveBeenCalled();
    });

    it('still runs a bcrypt compare for an unknown identifier, so the response takes the same shape of work either way (black-box D)', async () => {
        vi.mocked(User.findOne).mockResolvedValue(null as never);

        const res = await login({ identifier: 'nobody', password: 'x' });

        expect(res.status).toHaveBeenCalledWith(401);
        expect(bcrypt.compare).toHaveBeenCalledWith('x', expect.stringMatching(/^\$2[aby]\$/));
    });

    it('rejects local login for an OIDC account even if a legacy password hash remains, while preserving timing work', async () => {
        const oidcUser = sam(true, 'oidc');
        vi.mocked(User.findOne).mockResolvedValue(oidcUser as never);

        const res = await login({ identifier: 'sam', password: 'secret1' });

        expect(res.status).toHaveBeenCalledWith(401);
        expect(oidcUser.comparePassword).not.toHaveBeenCalled();
        expect(bcrypt.compare).toHaveBeenCalledWith('secret1', expect.stringMatching(/^\$2[aby]\$/));
        expect(audit).toHaveBeenCalledWith(expect.anything(), {
            action: 'login', outcome: 'failure', reason: 'oidc_only_account', target: { id: 'u1', username: 'sam' },
        });
    });

    it('rejects local login with 403 when local authentication is disabled', async () => {
        vi.mocked(isLocalAuthEnabled).mockReturnValue(false);

        const res = await login({ identifier: 'sam', password: 'secret1' });

        expect(res.status).toHaveBeenCalledWith(403);
        expect(User.findOne).not.toHaveBeenCalled();
        expect(audit).toHaveBeenCalledWith(expect.anything(), {
            action: 'login', outcome: 'failure', reason: 'local_auth_disabled',
        });
    });
});

describe('getAuthConfig', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(isLocalAuthEnabled).mockReturnValue(true);
        vi.mocked(isSignupEnabled).mockReturnValue(true);
    });

    it('exposes localAuthEnabled alongside signup and OIDC flags', () => {
        vi.mocked(isLocalAuthEnabled).mockReturnValue(false);
        vi.mocked(isSignupEnabled).mockReturnValue(false);
        const res = response();

        getAuthConfig({} as never, res as never);

        expect(res.json).toHaveBeenCalledWith({
            localAuthEnabled: false,
            signupEnabled: false,
            oidcEnabled: false,
            oidcProviderName: 'SSO',
        });
    });
});

describe('signup auditing', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(isLocalAuthEnabled).mockReturnValue(true);
        vi.mocked(isSignupEnabled).mockReturnValue(true);
        vi.mocked(User.findOne).mockResolvedValue(null as never);
    });
    const signup = (body: Record<string, unknown>) => {
        const res = response();
        return signupUser({ body, ip: '203.0.113.7' } as never, res as never).then(() => res);
    };

    it('records a new account', async () => {
        await signup({ username: 'alex', email: 'alex@example.com', password: 'secret1' });

        expect(audit).toHaveBeenCalledWith(expect.anything(), { action: 'signup', outcome: 'success', actor: { id: 'new-id', username: 'alex' } });
    });

    it('records a signup refused because registration is closed', async () => {
        vi.mocked(isSignupEnabled).mockReturnValue(false);

        const res = await signup({ username: 'alex', email: 'alex@example.com', password: 'secret1' });

        expect(res.status).toHaveBeenCalledWith(403);
        expect(audit).toHaveBeenCalledWith(expect.anything(), { action: 'signup', outcome: 'failure', reason: 'signup_disabled' });
    });

    it('refuses signup with 403 when local authentication is disabled', async () => {
        vi.mocked(isLocalAuthEnabled).mockReturnValue(false);

        const res = await signup({ username: 'alex', email: 'alex@example.com', password: 'secret1' });

        expect(res.status).toHaveBeenCalledWith(403);
        expect(User.findOne).not.toHaveBeenCalled();
        expect(audit).toHaveBeenCalledWith(expect.anything(), { action: 'signup', outcome: 'failure', reason: 'local_auth_disabled' });
    });

    it('records a signup with an email that is taken', async () => {
        vi.mocked(User.findOne).mockResolvedValue({ _id: 'u1' } as never);

        await signup({ username: 'alex', email: 'sam@example.com', password: 'secret1' });

        expect(audit).toHaveBeenCalledWith(expect.anything(), { action: 'signup', outcome: 'failure', reason: 'user_exists' });
    });

    it('also checks the username, not just the email, for a conflict (black-box C)', async () => {
        await signup({ username: 'sam', email: 'new@example.com', password: 'secret1' });

        expect(User.findOne).toHaveBeenCalledWith({ $or: [{ email: 'new@example.com' }, { username: 'sam' }] });
    });

    it('never echoes the password hash back in the response (black-box A)', async () => {
        const res = await signup({ username: 'alex', email: 'alex@example.com', password: 'secret1' });

        expect(res.status).toHaveBeenCalledWith(201);
        const body = vi.mocked(res.json).mock.calls[0][0];
        expect(body.newUser).not.toHaveProperty('password');
        expect(JSON.stringify(body)).not.toContain('secret1');
    });
});
