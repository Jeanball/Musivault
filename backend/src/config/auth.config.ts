import { isOIDCEnabled } from './oidc.config';
import { logger } from './logger.config';

/**
 * Local (username/email + password) authentication can be turned off once OIDC
 * is configured so every sign-in goes through the identity provider.
 *
 * If LOCAL_AUTH_ENABLED=false is set without OIDC configured, local auth stays
 * enabled as a safety guard so the instance cannot become unreachable.
 */
export function isLocalAuthEnabled(): boolean {
    if (process.env.LOCAL_AUTH_ENABLED !== 'false') {
        return true;
    }
    return !isOIDCEnabled();
}

/**
 * Emits a startup warning when LOCAL_AUTH_ENABLED=false is set without OIDC
 * configured, explaining why local authentication remains active.
 */
export function logAuthConfigWarnings(): void {
    if (process.env.LOCAL_AUTH_ENABLED === 'false' && !isOIDCEnabled()) {
        logger.warn('LOCAL_AUTH_ENABLED=false is ignored because OIDC is not configured; keeping local authentication enabled to prevent lockout.');
    }
}

/**
 * Local (email + password) signup can be turned off on self-hosted instances
 * so a public URL does not let anyone create an account. Turning off local
 * auth also closes signup. OIDC sign-in is not affected: it stays governed by
 * its own configuration.
 */
export function isSignupEnabled(): boolean {
    return isLocalAuthEnabled() && process.env.SIGNUP_ENABLED !== 'false';
}
