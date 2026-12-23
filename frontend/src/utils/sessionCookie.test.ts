import { describe, expect, it } from 'vitest';
import { sessionNotKeptReason } from './sessionCookie';

const at = (protocol: string, hostname: string) => sessionNotKeptReason({ protocol, hostname });

describe('sessionNotKeptReason', () => {
    it('blames plain HTTP on a LAN address or a domain: the Secure login cookie is dropped there', () => {
        expect(at('http:', '192.168.1.151')).toBe('insecure');
        expect(at('http:', 'musivault.home')).toBe('insecure');
    });

    it('does not blame HTTP on localhost or a loopback address, where browsers keep Secure cookies', () => {
        expect(at('http:', 'localhost')).toBe('blocked');
        expect(at('http:', 'app.localhost')).toBe('blocked');
        expect(at('http:', '127.0.0.1')).toBe('blocked');
        expect(at('http:', '[::1]')).toBe('blocked');
    });

    it('falls back to the cookies-blocked message over HTTPS', () => {
        expect(at('https:', 'music.example.com')).toBe('blocked');
    });
});
