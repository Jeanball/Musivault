import { describe, expect, it } from 'vitest';
import type { WantItem } from '../types/wantlist.types';
import { applyWantFilters, defaultOrder, filterWants, formatPrice, latestPriceCheck, ownedConditions, sellMasterUrl, sellReleaseUrl, sortWants, wantFormats } from './wantlist';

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

describe('formatPrice', () => {
    it('formats a price in its currency and locale', () => {
        expect(formatPrice(85, 'EUR', 'en-US')).toBe('€85.00');
        expect(formatPrice(85, 'USD', 'en-US')).toBe('$85.00');
    });

    it('falls back to the plain number when there is no currency, or an unknown one', () => {
        expect(formatPrice(85, undefined)).toBe('85.00');
        expect(formatPrice(85, 'NOT-A-CODE', 'en-US')).toBe('85.00 NOT-A-CODE');
    });
});

describe('latestPriceCheck', () => {
    it('is the most recent check of any want, and undefined before the first one', () => {
        const checked = (checkedAt: string) => want({ market: { forSale: 1, checkedAt } });

        expect(latestPriceCheck([symbolic, bjork])).toBeUndefined();
        expect(latestPriceCheck([checked('2026-12-01T10:00:00.000Z'), symbolic, checked('2026-12-04T10:00:00.000Z')])).toBe('2026-12-04T10:00:00.000Z');
    });
});

describe('sortWants by price', () => {
    const priced = (title: string, lowest?: number) => want({ title, market: { forSale: lowest ? 1 : 0, lowest, currency: 'EUR', checkedAt: '2026-12-04T10:00:00.000Z' } });

    it('puts the lowest asking price first and wants without a price last', () => {
        const sorted = sortWants([priced('Dear', 90), want({ title: 'Unchecked' }), priced('Cheap', 5), priced('None')], 'price');

        expect(sorted.map(w => w.title)).toEqual(['Cheap', 'Dear', 'None', 'Unchecked']);
    });
});

describe('wantFormats and applyWantFilters', () => {
    const local = want({ releaseId: 9, artist: 'Shelter', title: 'Local', format: 'Vinyl', origin: 'musivault' });
    const forSale = want({ releaseId: 8, artist: 'Death', title: 'Human', format: 'CD', market: { forSale: 2, lowest: 12, currency: 'EUR', checkedAt: '2026-12-04T10:00:00.000Z' } });
    const nothing = want({ releaseId: 7, artist: 'Death', title: 'Leprosy', format: 'CD', market: { forSale: 0, checkedAt: '2026-12-04T10:00:00.000Z' } });
    const all = [symbolic, bjork, theBand, local, forSale, nothing];
    const none = { query: '', format: 'all', forSaleOnly: false, musivaultOnly: false, hideOwned: false };

    it('lists the formats present, the most common first', () => {
        expect(wantFormats([symbolic, theBand, local, bjork])).toEqual(['Vinyl', 'CD']);
        expect(wantFormats(all)).toEqual(['CD', 'Vinyl']); // a tie is alphabetical
        expect(wantFormats([want({})])).toEqual([]);
    });

    it('keeps everything with no filter set', () => {
        expect(applyWantFilters(all, none)).toHaveLength(6);
    });

    it('filters by format', () => {
        expect(applyWantFilters(all, { ...none, format: 'CD' }).map(w => w.title)).toEqual(['Homogenic', 'Human', 'Leprosy']);
    });

    it('keeps only wants with copies for sale, leaving out unchecked ones and ones with none for sale', () => {
        expect(applyWantFilters(all, { ...none, forSaleOnly: true })).toEqual([forSale]);
    });

    it('keeps only the wants kept in Musivault', () => {
        expect(applyWantFilters(all, { ...none, musivaultOnly: true })).toEqual([local]);
    });

    it('combines the filters with the text search', () => {
        expect(applyWantFilters(all, { ...none, format: 'CD', query: 'death' }).map(w => w.title)).toEqual(['Human', 'Leprosy']);
        expect(applyWantFilters(all, { ...none, format: 'Vinyl', forSaleOnly: true })).toEqual([]);
    });
});

describe('sortWants direction and columns', () => {
    const noYear = want({ releaseId: 40, artist: 'Zed', title: 'No year' });
    const titles = (wants: WantItem[]) => wants.map(w => w.title);

    it('starts the date added newest first and every other column ascending', () => {
        expect(defaultOrder('added')).toBe('desc');
        expect(['artist', 'title', 'year', 'format', 'label', 'price'].map(s => defaultOrder(s as never))).toEqual(Array(6).fill('asc'));
    });

    it('reverses any column on request', () => {
        expect(titles(sortWants([symbolic, bjork, theBand], 'title', false, 'desc'))).toEqual(['Symbolic', 'Stage Fright', 'Homogenic']);
        expect(titles(sortWants([symbolic, bjork, theBand], 'added', false, 'asc'))).toEqual(['Homogenic', 'Symbolic', 'Stage Fright']);
    });

    it('keeps wants without a value last in either direction', () => {
        expect(titles(sortWants([noYear, symbolic, bjork], 'year', false, 'asc'))).toEqual(['Symbolic', 'Homogenic', 'No year']);
        expect(titles(sortWants([noYear, symbolic, bjork], 'year', false, 'desc'))).toEqual(['Homogenic', 'Symbolic', 'No year']);
    });

    it('sorts by format and by label, A to Z', () => {
        const a = want({ releaseId: 41, title: 'A', format: 'Vinyl', label: 'Zzz Records' });
        const b = want({ releaseId: 42, title: 'B', format: 'CD', label: 'Aaa Records' });
        const none = want({ releaseId: 43, title: 'None' });

        expect(titles(sortWants([a, none, b], 'format'))).toEqual(['B', 'A', 'None']);
        expect(titles(sortWants([a, none, b], 'label'))).toEqual(['B', 'A', 'None']);
        expect(titles(sortWants([a, none, b], 'label', false, 'desc'))).toEqual(['A', 'B', 'None']);
    });

    it('breaks ties by artist and title, A to Z, whichever way the column runs', () => {
        const x = want({ releaseId: 44, artist: 'Alpha', title: 'One', year: 2000 });
        const y = want({ releaseId: 45, artist: 'Beta', title: 'Two', year: 2000 });

        expect(titles(sortWants([y, x], 'year', false, 'desc'))).toEqual(['One', 'Two']);
    });
});

describe('owned wants', () => {
    const owned = want({ releaseId: 50, title: 'Owned', owned: { itemId: 'i1', copies: [{ mediaCondition: 'VG+', sleeveCondition: 'VG' }, { mediaCondition: 'NM' }, {}] } });
    const other = want({ releaseId: 51, title: 'Other', otherPressings: 2 });
    const none = { query: '', format: 'all', forSaleOnly: false, musivaultOnly: false, hideOwned: false };

    it('hides the wants whose exact release is in the collection, and only those', () => {
        expect(applyWantFilters([owned, other, symbolic], { ...none, hideOwned: true }).map(w => w.title)).toEqual(['Other', 'Symbolic']);
    });

    it('lists the condition of each owned copy as media / sleeve, skipping copies with none', () => {
        expect(ownedConditions(owned)).toEqual(['VG+ / VG', 'NM']);
        expect(ownedConditions(other)).toEqual([]);
    });
});
