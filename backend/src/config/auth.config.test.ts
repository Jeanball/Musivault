import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { isLocalAuthEnabled, isSignupEnabled, logAuthConfigWarnings } from './auth.config';
import { logger } from './logger.config';

const ENV_KEYS = ['LOCAL_AUTH_ENABLED', 'SIGNUP_ENABLED', 'OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET'] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]));

function setOidc(enabled: boolean) {
    if (enabled) {
        process.env.OIDC_ISSUER = 'https://idp.example';
        process.env.OIDC_CLIENT_ID = 'client-id';
        process.env.OIDC_CLIENT_SECRET = 'client-secret';
    } else {
        delete process.env.OIDC_ISSUER;
        delete process.env.OIDC_CLIENT_ID;
        delete process.env.OIDC_CLIENT_SECRET;
    }
}

describe('auth.config', () => {
    beforeEach(() => vi.clearAllMocks());

    afterEach(() => {
        for (const k of ENV_KEYS) {
            if (savedEnv[k] === undefined) delete process.env[k];
            else process.env[k] = savedEnv[k];
        }
    });

    it('keeps local auth enabled by default', () => {
        delete process.env.LOCAL_AUTH_ENABLED;
        setOidc(true);

        expect(isLocalAuthEnabled()).toBe(true);
    });

    it('disables local auth and signup when LOCAL_AUTH_ENABLED=false and OIDC is configured', () => {
        process.env.LOCAL_AUTH_ENABLED = 'false';
        delete process.env.SIGNUP_ENABLED;
        setOidc(true);

        expect(isLocalAuthEnabled()).toBe(false);
        expect(isSignupEnabled()).toBe(false);
    });

    it('keeps local auth enabled when LOCAL_AUTH_ENABLED=false without OIDC configured', () => {
        process.env.LOCAL_AUTH_ENABLED = 'false';
        delete process.env.SIGNUP_ENABLED;
        setOidc(false);

        expect(isLocalAuthEnabled()).toBe(true);
        expect(isSignupEnabled()).toBe(true);
    });

    it('logs a startup warning when LOCAL_AUTH_ENABLED=false is ignored because OIDC is missing', () => {
        process.env.LOCAL_AUTH_ENABLED = 'false';
        setOidc(false);

        logAuthConfigWarnings();

        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('LOCAL_AUTH_ENABLED=false'));
    });

    it('does not log a warning when LOCAL_AUTH_ENABLED=false has OIDC configured', () => {
        process.env.LOCAL_AUTH_ENABLED = 'false';
        setOidc(true);

        logAuthConfigWarnings();

        expect(logger.warn).not.toHaveBeenCalled();
    });
});
