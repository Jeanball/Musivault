import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { allowsLocalNetworkOrigins, getCorsOrigins, isLocalNetworkOrigin, isSameOriginRequest } from './cors.config';

const env = (vars: Record<string, string>) => vars as NodeJS.ProcessEnv;

describe('getCorsOrigins', () => {
    it('accepts any origin for CORS_ORIGINS=*', () => {
        expect(getCorsOrigins(env({ CORS_ORIGINS: '*' }))).toBe(true);
        expect(getCorsOrigins(env({ CORS_ORIGINS: '*', NODE_ENV: 'production' }))).toBe(true);
    });

    it('accepts no cross-origin request in production without CORS_ORIGINS (A-10/black-box E): same-origin is unaffected', () => {
        expect(getCorsOrigins(env({ NODE_ENV: 'production' }))).toEqual([]);
    });

    it('uses the explicit list, trimmed, in production and in development', () => {
        const list = ' https://a.example.com , https://b.example.com';
        expect(getCorsOrigins(env({ NODE_ENV: 'production', CORS_ORIGINS: list }))).toEqual(['https://a.example.com', 'https://b.example.com']);
        expect(getCorsOrigins(env({ NODE_ENV: 'development', CORS_ORIGINS: list }))).toEqual(['https://a.example.com', 'https://b.example.com']);
    });

    it('falls back to the Vite and Docker dev ports on localhost in development', () => {
        expect(getCorsOrigins(env({ NODE_ENV: 'development' }))).toEqual(['http://localhost:5173', 'http://localhost:3000']);
        expect(getCorsOrigins(env({}))).toEqual(['http://localhost:5173', 'http://localhost:3000']);
    });
});

describe('allowsLocalNetworkOrigins', () => {
    it('is on in development and when NODE_ENV is unset', () => {
        expect(allowsLocalNetworkOrigins(env({ NODE_ENV: 'development' }))).toBe(true);
        expect(allowsLocalNetworkOrigins(env({}))).toBe(true);
    });

    it('is off in production, with or without CORS_ORIGINS', () => {
        expect(allowsLocalNetworkOrigins(env({ NODE_ENV: 'production' }))).toBe(false);
        expect(allowsLocalNetworkOrigins(env({ NODE_ENV: 'production', CORS_ORIGINS: 'https://a.example.com' }))).toBe(false);
    });

    it('is off when CORS_ORIGINS lists origins explicitly, even in development', () => {
        expect(allowsLocalNetworkOrigins(env({ NODE_ENV: 'development', CORS_ORIGINS: 'http://localhost:5173' }))).toBe(false);
    });
});

describe('isLocalNetworkOrigin', () => {
    it.each([
        'http://localhost:5173',
        'http://localhost:5174',
        'http://127.0.0.1:5173',
        'http://127.1.2.3:5173',
        'http://[::1]:5173',
        'http://0.0.0.0:5173',
        'http://192.168.1.15:5173',
        'http://10.0.0.7:5173',
        'http://172.16.0.1:5173',
        'http://172.31.255.254:5173',
        'https://192.168.0.2',
    ])('accepts %s', origin => {
        expect(isLocalNetworkOrigin(origin)).toBe(true);
    });

    it.each([
        'https://example.com',
        'http://8.8.8.8:5173',
        'http://172.15.0.1:5173',
        'http://172.32.0.1:5173',
        'http://192.169.1.1:5173',
        'http://11.0.0.1:5173',
        'http://999.168.1.1:5173',
        'http://localhost.example.com',
        'http://192.168.1.1.example.com',
        'http://example.com:5173/localhost',
        'ftp://localhost',
        'file:///tmp/x',
        'null',
        '',
        'not a url',
    ])('rejects %s', origin => {
        expect(isLocalNetworkOrigin(origin)).toBe(false);
    });
});

describe('isSameOriginRequest', () => {
    it('accepts an Origin that names the host the request was sent to, over http or https', () => {
        expect(isSameOriginRequest('https://music.example.com', 'music.example.com')).toBe(true);
        expect(isSameOriginRequest('http://192.168.1.5:3000', '192.168.1.5:3000')).toBe(true);
        expect(isSameOriginRequest('https://Music.Example.com', 'music.example.com')).toBe(true);
    });

    it('refuses another host, another port, a look-alike host and a missing or malformed value', () => {
        expect(isSameOriginRequest('https://evil.example.com', 'music.example.com')).toBe(false);
        expect(isSameOriginRequest('https://music.example.com:8443', 'music.example.com')).toBe(false);
        expect(isSameOriginRequest('https://music.example.com.evil.com', 'music.example.com')).toBe(false);
        expect(isSameOriginRequest('https://music.example.com', undefined)).toBe(false);
        expect(isSameOriginRequest('not a url', 'music.example.com')).toBe(false);
    });
});

describe('the shipped nginx and isSameOriginRequest', () => {
    // isSameOriginRequest compares the Origin with the Host header, and a browser's Origin carries the port
    // (http://host:3000). nginx's $host has no port, so a deployment on a port other than 80/443 (the default
    // compose file maps 3000) would refuse every login with "Not allowed by CORS". $http_host keeps the port.
    const nginx = readFileSync(path.resolve(__dirname, '../../../frontend/nginx.conf.template'), 'utf8');
    const hostHeaders = nginx.split('\n').filter(line => /proxy_set_header\s+Host\b/.test(line));

    it('proxies /api and /uploads with the Host header the client sent, port included', () => {
        expect(hostHeaders).toHaveLength(2);
        for (const line of hostHeaders) expect(line).toMatch(/\$http_host;/);
    });

    it('accepts the pair nginx then sends for a deployment on port 3000', () => {
        expect(isSameOriginRequest('http://192.168.1.5:3000', '192.168.1.5:3000')).toBe(true);
    });
});
