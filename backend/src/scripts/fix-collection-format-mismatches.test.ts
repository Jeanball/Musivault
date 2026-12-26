import { describe, expect, it } from 'vitest';
import {
    buildUpdatedFormat,
    detectDiscogsFormat,
    hasConflictingHigherPriorityFormat,
    normalizeStoredFormat,
    parseArgs,
    scoreMasterVersion,
    scoreSearchHit,
    type DiscogsVersionWithStats,
} from './fix-collection-format-mismatches';
import type { DiscogsSearchResultExtended } from '../types/discogs.types';

describe('fix-collection-format-mismatches helpers', () => {
    describe('parseArgs', () => {
        it('defaults to dry-run mode and processes all active issue statuses', () => {
            const args = parseArgs(['--user=alice']);
            expect(args.user).toBe('alice');
            expect(args.apply).toBe(false);
            expect(args.statuses).toEqual(['mismatch', 'unknown', 'error']);
            expect(args.includeIgnored).toBe(false);
            expect(args.skipPrices).toBe(false);
            expect(args.keepOverrides).toBe(false);
        });

        it('parses all supported flags', () => {
            const args = parseArgs([
                '--user=alice@example.com',
                '--apply',
                '--format=CD',
                '--status=unknown,error',
                '--include-ignored',
                '--limit=10',
                '--delay-ms=1500',
                '--skip-prices',
                '--keep-overrides',
                '--report=/tmp/out.json',
            ]);
            expect(args).toMatchObject({
                user: 'alice@example.com',
                apply: true,
                format: 'CD',
                statuses: ['unknown', 'error'],
                includeIgnored: true,
                limit: 10,
                delayMs: 1500,
                skipPrices: true,
                keepOverrides: true,
                report: '/tmp/out.json',
            });
        });

        it('rejects unknown flags and invalid options', () => {
            expect(() => parseArgs(['--bogus'])).toThrow(/Unknown argument/);
            expect(() => parseArgs(['--limit=0'])).toThrow(/Invalid --limit/);
            expect(() => parseArgs(['--delay-ms=100'])).toThrow(/Invalid --delay-ms/);
            expect(() => parseArgs(['--status=bogus'])).toThrow(/Invalid --status/);
        });
    });

    describe('format detection and conflict rules', () => {
        it('normalizes stored and Discogs formats consistently with verify-collection-formats', () => {
            expect(normalizeStoredFormat('Vinyl')).toBe('Vinyl');
            expect(normalizeStoredFormat('Compact Disc')).toBe('CD');
            expect(normalizeStoredFormat('CDr')).toBe('CD');
            expect(normalizeStoredFormat('Cassette')).toBe('Cassette');

            // Vinyl takes priority over CD in verify-collection-formats.ts
            expect(detectDiscogsFormat([{ name: 'Vinyl' }, { name: 'CD' }])).toBe('Vinyl');
            expect(detectDiscogsFormat([{ name: 'CD', descriptions: ['Album'] }])).toBe('CD');
            expect(detectDiscogsFormat([{ name: 'Cassette' }])).toBe('Cassette');
            expect(detectDiscogsFormat([{ name: 'File' }])).toBe('Unknown');
        });

        it('flags higher-priority conflicting formats so combos are not chosen for CD or Cassette', () => {
            expect(hasConflictingHigherPriorityFormat(['Vinyl', 'CD'], 'CD')).toBe(true);
            expect(hasConflictingHigherPriorityFormat(['CD'], 'CD')).toBe(false);
            expect(hasConflictingHigherPriorityFormat(['CD', 'Cassette'], 'Cassette')).toBe(true);
            expect(hasConflictingHigherPriorityFormat(['Vinyl', 'CD'], 'Vinyl')).toBe(false);
        });
    });

    describe('scoreMasterVersion', () => {
        const makeVersion = (overrides: Partial<DiscogsVersionWithStats>): DiscogsVersionWithStats => ({
            id: 100,
            title: 'Discovery',
            format: 'CD, Album',
            label: 'Virgin',
            country: 'Europe',
            released: '2001',
            major_formats: ['CD'],
            stats: { community: { in_collection: 500 } },
            ...overrides,
        });

        it('rejects Vinyl+CD bundles when searching for a CD', () => {
            const combo = makeVersion({ format: '2xLP, Album + CD', major_formats: ['Vinyl', 'CD'] });
            expect(scoreMasterVersion(combo, 'CD', '2001')).toBeLessThan(0);
        });

        it('ranks retail pressed CD above promo, CDr, and single', () => {
            const retail = makeVersion({ id: 1, format: 'CD, Album', released: '2001' });
            const cdr = makeVersion({ id: 2, format: 'CDr, Album', major_formats: ['CDr'], released: '2001' });
            const promo = makeVersion({ id: 3, format: 'CD, Album, Promo', released: '2001' });
            const single = makeVersion({ id: 4, format: 'CD, Single', released: '2001' });

            expect(scoreMasterVersion(retail, 'CD', '2001')).toBeGreaterThan(scoreMasterVersion(cdr, 'CD', '2001'));
            expect(scoreMasterVersion(cdr, 'CD', '2001')).toBeGreaterThan(scoreMasterVersion(promo, 'CD', '2001'));
            expect(scoreMasterVersion(retail, 'CD', '2001')).toBeGreaterThan(scoreMasterVersion(single, 'CD', '2001'));
        });
    });

    describe('scoreSearchHit', () => {
        const baseHit: DiscogsSearchResultExtended = {
            id: 42,
            title: 'Daft Punk - Discovery',
            year: '2001',
            thumb: '',
            type: 'release',
            format: ['CD', 'Album'],
        };

        it('accepts an accurate retail hit in the requested format', () => {
            expect(scoreSearchHit(baseHit, 'Daft Punk', 'Discovery', '2001', 'CD')).toBeGreaterThan(50);
        });

        it('rejects promos, wrong formats, and unrelated albums', () => {
            expect(scoreSearchHit({ ...baseHit, format: ['CD', 'Promo'] }, 'Daft Punk', 'Discovery', '2001', 'CD')).toBeLessThan(0);
            expect(scoreSearchHit({ ...baseHit, format: ['Vinyl', 'CD'] }, 'Daft Punk', 'Discovery', '2001', 'CD')).toBeLessThan(0);
            expect(scoreSearchHit({ ...baseHit, title: 'Other Band - Unrelated Record' }, 'Daft Punk', 'Discovery', '2001', 'CD')).toBeLessThan(0);
        });
    });

    describe('buildUpdatedFormat', () => {
        it('keeps the existing format name while refreshing descriptions and text from the matched release', () => {
            const updated = buildUpdatedFormat(
                { name: 'CD', descriptions: ['LP', '180g'], text: 'Red vinyl' },
                [{ name: 'CD', qty: '1', descriptions: ['Album', 'Reissue'], text: 'Digipak' }],
                'CD'
            );
            expect(updated).toEqual({
                name: 'CD',
                descriptions: ['Album', 'Reissue'],
                text: 'Digipak',
            });
        });

        it('preserves CDr in descriptions when keeping normalized name CD', () => {
            const updated = buildUpdatedFormat(
                { name: 'CD', descriptions: [], text: '' },
                [{ name: 'CDr', qty: '1', descriptions: ['Album'] }],
                'CD'
            );
            expect(updated).toEqual({
                name: 'CD',
                descriptions: ['CDr', 'Album'],
                text: '',
            });
        });
    });
});
