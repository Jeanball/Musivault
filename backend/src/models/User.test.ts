import { describe, expect, it } from 'vitest';
import { nextTokenVersion } from './User';

describe('nextTokenVersion (A-6)', () => {
    it('bumps the version when an existing account changes its password', () => {
        expect(nextTokenVersion(false, true, 0)).toBe(1);
        expect(nextTokenVersion(false, true, 5)).toBe(6);
    });

    it('bumps the version when an existing account has its password cleared (OIDC linking)', () => {
        expect(nextTokenVersion(false, true, 2)).toBe(3);
    });

    it('does not bump on creation, so the token generated before the first save stays valid', () => {
        expect(nextTokenVersion(true, true, 0)).toBe(0);
    });

    it('does not bump when the password was not touched', () => {
        expect(nextTokenVersion(false, false, 3)).toBe(3);
    });
});
