import { describe, expect, it, vi } from 'vitest';
import {
    MAX_RATE_LIMIT_RETRIES, artistEquals, formatFits, isNotRetailPressing, isUnaskedPressing, parseDiscogsCondition, wantedFormatTags, withRateLimitRetry
} from './discogs.utils';

describe('parseDiscogsCondition', () => {
    it.each([
        ['Mint (M)', 'M'],
        ['Near Mint (NM or M-)', 'NM'],
        ['Very Good Plus (VG+)', 'VG+'],
        ['Very Good (VG)', 'VG'],
        ['Good Plus (G+)', 'G+'],
        ['Good (G)', 'G'],
        ['Fair (F)', 'F'],
        ['Poor (P)', 'P']
    ])('maps "%s" to %s', (value, code) => {
        expect(parseDiscogsCondition(value)).toBe(code);
    });

    it('returns undefined for an empty or missing value', () => {
        expect(parseDiscogsCondition(undefined)).toBeUndefined();
        expect(parseDiscogsCondition('')).toBeUndefined();
    });

    it('returns undefined for a grade it does not know', () => {
        expect(parseDiscogsCondition('Sealed (SEALED)')).toBeUndefined();
        expect(parseDiscogsCondition('Whatever')).toBeUndefined();
    });

    it('keeps the sleeve-only values for a sleeve, and drops them for the media', () => {
        expect(parseDiscogsCondition('Generic', { sleeve: true })).toBe('Generic');
        expect(parseDiscogsCondition('Not Graded', { sleeve: true })).toBe('Not Graded');
        expect(parseDiscogsCondition('No Cover', { sleeve: true })).toBe('No Cover');
        expect(parseDiscogsCondition('No Cover')).toBeUndefined();
    });

    it('still maps ordinary grades for a sleeve', () => {
        expect(parseDiscogsCondition('Very Good Plus (VG+)', { sleeve: true })).toBe('VG+');
    });
});

describe('withRateLimitRetry', () => {
    const throttled = () => Object.assign(new Error('429'), { isAxiosError: true, response: { status: 429 } });
    const failing = (status: number) => Object.assign(new Error(String(status)), { isAxiosError: true, response: { status } });
    const options = { context: 'test', waitMs: 1 };

    it('returns the result straight away when the request works', async () => {
        const request = vi.fn().mockResolvedValue('ok');

        expect(await withRateLimitRetry(request, options)).toBe('ok');
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('waits and tries again when Discogs throttles the request', async () => {
        const request = vi.fn().mockRejectedValueOnce(throttled()).mockRejectedValueOnce(throttled()).mockResolvedValue('ok');

        expect(await withRateLimitRetry(request, options)).toBe('ok');
        expect(request).toHaveBeenCalledTimes(3);
    });

    it('gives up after the retries and throws the 429', async () => {
        const request = vi.fn().mockRejectedValue(throttled());

        await expect(withRateLimitRetry(request, options)).rejects.toThrow('429');
        expect(request).toHaveBeenCalledTimes(MAX_RATE_LIMIT_RETRIES + 1);
    });

    it('does not retry any other error', async () => {
        const request = vi.fn().mockRejectedValue(failing(500));

        await expect(withRateLimitRetry(request, options)).rejects.toThrow('500');
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('does not retry an error that is not from Discogs', async () => {
        const request = vi.fn().mockRejectedValue(new Error('boom'));

        await expect(withRateLimitRetry(request, options)).rejects.toThrow('boom');
        expect(request).toHaveBeenCalledTimes(1);
    });
});

describe('formatFits', () => {
    it.each([
        ['Vinyl', ['Vinyl', 'LP', 'Album'], true],
        ['vinyl', ['Vinyl', 'LP'], true],
        ['Vinyle', ['Vinyl', 'LP'], true],
        ['CD', ['Vinyl', 'LP', 'Album'], false],
        ['Cassette', ['DVD', 'NTSC', 'DVD-Video'], false],
        ['7"', ['Vinyl', '7"', '45 RPM', 'Single'], true],
        ['7"', ['CD', 'Maxi-Single'], false],
        ['Vinyl, 12"', ['Vinyl', '12"', 'EP'], true],
        ['Vinyl, 12"', ['Vinyl', '7"'], false],
        ['LP', ['Vinyl', 'LP', 'Album'], true]
    ])('"%s" against %j is %s', (wanted, tags, expected) => {
        expect(formatFits(wanted, tags)).toBe(expected);
    });

    it('is no evidence either way when the row or the hit names no format', () => {
        expect(formatFits(undefined, ['Vinyl'])).toBeUndefined();
        expect(formatFits('', ['Vinyl'])).toBeUndefined();
        expect(formatFits('Vinyl', undefined)).toBeUndefined();
        expect(formatFits('Vinyl', [])).toBeUndefined();
    });
});

describe('wantedFormatTags', () => {
    it('splits a cell into lower-case Discogs tags', () => {
        expect(wantedFormatTags('Vinyl, 7"')).toEqual(['vinyl', '7"']);
        expect(wantedFormatTags(undefined)).toEqual([]);
    });
});

describe('isNotRetailPressing', () => {
    it.each([
        [['Vinyl', '7"', 'EP', 'Promo'], true],
        [['CD', 'Unofficial Release', 'Compilation'], true],
        [['Vinyl', 'LP', 'Test Pressing'], true],
        [['Vinyl', 'LP', 'Misprint', 'Stereo'], true],
        [['Vinyl', 'LP', 'Album', 'Reissue'], false],
        [undefined, false]
    ])('%j is %s', (tags, expected) => {
        expect(isNotRetailPressing(tags)).toBe(expected);
    });
});

describe('artistEquals', () => {
    it.each([
        ['Pink Floyd', 'Pink Floyd', true],
        ['pink floyd', 'Pink Floyd (2)', true],
        ['Guns N\' Roses', 'Guns N Roses', true],
        ['Pink Floyd', 'The Australian Pink Floyd Show', false],
        ['Nirvana', 'Nirvana Tribute', false]
    ])('"%s" against "%s" is %s', (searched, found, expected) => {
        expect(artistEquals(searched, found)).toBe(expected);
    });
});

describe('isUnaskedPressing', () => {
    it.each([
        [['Vinyl', 'LP', 'Promo'], undefined, true],
        [['Vinyl', 'LP', 'Promo'], 'Vinyl', true],
        [['Vinyl', 'LP', 'Promo'], 'Vinyl, Promo', false],
        [['CD', 'Album', 'Unofficial Release'], 'CD', true],
        [['CD', 'Album', 'Unofficial Release'], 'CD, Unofficial Release', false],
        [['Vinyl', 'LP', 'Album', 'Unofficial Release'], 'Vinyl, LP', true],
        [['Vinyl', 'LP', 'Album', 'Unofficial Release'], 'Vinyl, LP, Unofficial Release', false],
        [['Vinyl', 'LP', 'Album', 'Reissue'], 'Vinyl', false],
        [undefined, 'Vinyl', false]
    ])('%j for a row saying %j is %s', (tags, wanted, expected) => {
        expect(isUnaskedPressing(tags, wanted)).toBe(expected);
    });
});
