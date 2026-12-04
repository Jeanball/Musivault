import { describe, expect, it } from 'vitest';
import type { WantItem } from '../types/wantlist.types';
import { filterWants, sellMasterUrl, sellReleaseUrl, sortWants } from './wantlist';

const want = (over: Partial<WantItem>): WantItem => ({
    _id: String(over.releaseId ?? 1),
    releaseId: 1,
    artist: 'Artist',
    title: 'Title',
    formatDescriptions: [],
    genres: [],
    styles: [],
    dateAdded: '2024-01-01T00:00:00.000Z',
    origin: 'discogs',
    ...over
});

const symbolic = want({ releaseId: 1396918, artist: 'Death', title: 'Symbolic', year: 1995, format: 'Vinyl', formatDescriptions: ['LP', 'Album'], label: 'Roadrunner Records', catno: 'RR 8970-2', styles: ['Death Metal'], dateAdded: '2024-03-01T00:00:00.000Z' });
const bjork = want({ releaseId: 2, artist: 'Björk', title: 'Homogenic', year: 1997, format: 'CD', genres: ['Electronic'], dateAdded: '2023-01-01T00:00:00.000Z' });
const theBand = want({ releaseId: 3, artist: 'The Band', title: 'Stage Fright', format: 'Vinyl', dateAdded: '2025-01-01T00:00:00.000Z' });

describe('Discogs links', () => {
    it('points to the copies for sale of one pressing, cheapest first', () => {
        expect(sellReleaseUrl(1396918)).toBe('https://www.discogs.com/sell/release/1396918?sort=price%2Casc');
    });

    it('points to the copies of every pressing of an album, cheapest first', () => {
        expect(sellMasterUrl(15896)).toBe('https://www.discogs.com/sell/list?master_id=15896&sort=price%2Casc');
    });
});

describe('filterWants', () => {
    const all = [symbolic, bjork, theBand];

    it('keeps everything for an empty or blank query', () => {
        expect(filterWants(all, '')).toHaveLength(3);
        expect(filterWants(all, '   ')).toHaveLength(3);
    });

    it('matches artist and title words, as prefixes', () => {
        expect(filterWants(all, 'sym')).toEqual([symbolic]);
        expect(filterWants(all, 'death symbolic')).toEqual([symbolic]);
    });

    it('ignores accents', () => {
        expect(filterWants(all, 'bjork')).toEqual([bjork]);
    });

    it('matches label, catalogue number, year, format, genre and style', () => {
        expect(filterWants(all, 'roadrunner')).toEqual([symbolic]);
        expect(filterWants(all, 'RR 8970')).toEqual([symbolic]);
        expect(filterWants(all, '1997')).toEqual([bjork]);
        expect(filterWants(all, 'cd')).toEqual([bjork]);
        expect(filterWants(all, 'electronic')).toEqual([bjork]);
        expect(filterWants(all, 'death metal')).toEqual([symbolic]);
    });

    it('matches either side of OR', () => {
        expect(filterWants(all, 'symbolic OR homogenic')).toEqual([symbolic, bjork]);
    });

    it('returns nothing when no want matches', () => {
        expect(filterWants(all, 'zzz')).toEqual([]);
    });

    it('does not change its input', () => {
        const input = [symbolic, bjork];
        filterWants(input, 'sym');
        expect(input).toEqual([symbolic, bjork]);
    });
});

describe('sortWants', () => {
    const all = [symbolic, bjork, theBand];

    it('puts the newest on the Discogs wantlist first by default', () => {
        expect(sortWants(all, 'added').map(w => w.title)).toEqual(['Stage Fright', 'Symbolic', 'Homogenic']);
    });

    it('sorts by artist A to Z, skipping a leading article only when asked', () => {
        expect(sortWants(all, 'artist').map(w => w.artist)).toEqual(['Björk', 'Death', 'The Band']);
        expect(sortWants(all, 'artist', true).map(w => w.artist)).toEqual(['The Band', 'Björk', 'Death']);
    });

    it('sorts by title A to Z', () => {
        expect(sortWants(all, 'title').map(w => w.title)).toEqual(['Homogenic', 'Stage Fright', 'Symbolic']);
    });

    it('sorts by year, oldest first, and wants without a year last', () => {
        expect(sortWants(all, 'year').map(w => w.title)).toEqual(['Symbolic', 'Homogenic', 'Stage Fright']);
    });

    it('keeps the pressings of one album together when sorting by artist', () => {
        const a = want({ releaseId: 10, artist: 'Death', title: 'Symbolic', year: 2014 });
        const b = want({ releaseId: 11, artist: 'Death', title: 'Symbolic', year: 1995 });
        const other = want({ releaseId: 12, artist: 'Death', title: 'Human', year: 1991 });

        expect(sortWants([a, other, b], 'artist').map(w => w.releaseId)).toEqual([12, 11, 10]);
    });

    it('returns a new array and leaves the input alone', () => {
        const input = [symbolic, bjork];
        const sorted = sortWants(input, 'title');
        expect(sorted).not.toBe(input);
        expect(input).toEqual([symbolic, bjork]);
    });
});
