import type { WantItem } from '../types/wantlist.types';
import { getSearchTermGroups, matchesSearchGroups } from './search';
import { compareArtistNames } from './artistSort';

export type WantSort = 'added' | 'artist' | 'title' | 'year' | 'format' | 'label' | 'price';
export type SortOrder = 'asc' | 'desc';

/** The direction a sort starts in: newest first for the date added, A to Z, oldest or cheapest first for the rest. */
export const defaultOrder = (sort: WantSort): SortOrder => (sort === 'added' ? 'desc' : 'asc');

const DISCOGS = 'https://www.discogs.com';

/** Copies for sale of this exact pressing on Discogs, cheapest first. */
export const sellReleaseUrl = (releaseId: number): string =>
    `${DISCOGS}/sell/release/${releaseId}?sort=price%2Casc`;

/** Copies for sale of every pressing of the album, cheapest first. */
export const sellMasterUrl = (masterId: number): string =>
    `${DISCOGS}/sell/list?master_id=${masterId}&sort=price%2Casc`;

/**
 * The wants matching a free-text query over artist, title, label, catalogue number, year, format, genres
 * and styles, with the Discogs-style matching of the collection search (accents and punctuation ignored,
 * words match as prefixes, `OR` separates alternatives). An empty query keeps everything.
 */
export function filterWants(wants: readonly WantItem[], query: string): WantItem[] {
    const groups = getSearchTermGroups(query);
    if (groups.length === 0) return [...wants];
    return wants.filter(want => matchesSearchGroups(groups, [
        want.artist, want.title, want.label, want.catno, want.year ? String(want.year) : undefined,
        want.format, ...want.formatDescriptions, ...want.genres, ...want.styles
    ]));
}

const byTitle = (a: WantItem, b: WantItem) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });

/**
 * The wants in the chosen order, as a new array. `added` is the date it went on the Discogs wantlist, `price`
 * the lowest asking price. Wants with no value for the sort (no year, format, label or price, or not checked)
 * come last in either direction. Ties fall back to artist, title, then year, A to Z and oldest first.
 * @param ignoreLeadingArticle sort "The Band" under B, like the collection
 * @param order defaults to `defaultOrder(sort)`
 */
export function sortWants(
    wants: readonly WantItem[],
    sort: WantSort,
    ignoreLeadingArticle = false,
    order: SortOrder = defaultOrder(sort)
): WantItem[] {
    const direction = order === 'asc' ? 1 : -1;
    const byArtist = (a: WantItem, b: WantItem) => compareArtistNames(a.artist, b.artist, ignoreLeadingArticle);
    const tieBreak = (a: WantItem, b: WantItem) => byArtist(a, b) || byTitle(a, b) || (a.year ?? Infinity) - (b.year ?? Infinity) || 0;

    /** Compare two optional values; a missing one is last whichever way the list runs. */
    const optional = <T extends string | number>(a: T | undefined, b: T | undefined, compare: (x: T, y: T) => number) => {
        if (a === undefined && b === undefined) return 0;
        if (a === undefined) return 1;
        if (b === undefined) return -1;
        return direction * compare(a, b);
    };
    const text = (x: string, y: string) => x.localeCompare(y, undefined, { sensitivity: 'base' });
    const number = (x: number, y: number) => x - y;

    const compare: Record<WantSort, (a: WantItem, b: WantItem) => number> = {
        added: (a, b) => direction * a.dateAdded.localeCompare(b.dateAdded),
        artist: (a, b) => direction * byArtist(a, b),
        title: (a, b) => direction * byTitle(a, b),
        year: (a, b) => optional(a.year, b.year, number),
        format: (a, b) => optional(a.format, b.format, text),
        label: (a, b) => optional(a.label, b.label, text),
        price: (a, b) => optional(a.market?.lowest, b.market?.lowest, number)
    };
    return [...wants].sort((a, b) => compare[sort](a, b) || tieBreak(a, b));
}

/** A price in its currency, in the user's locale; the bare number when the currency code isn't known. */
export function formatPrice(value: number, currency: string | undefined, locale?: string): string {
    if (!currency) return value.toFixed(2);
    try {
        return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value);
    } catch {
        return `${value.toFixed(2)} ${currency}`;
    }
}

/** When the most recent price check of any want ran (ISO date), or undefined when none has. */
export function latestPriceCheck(wants: readonly WantItem[]): string | undefined {
    let latest: string | undefined;
    for (const want of wants) {
        const checkedAt = want.market?.checkedAt;
        if (checkedAt && (!latest || checkedAt > latest)) latest = checkedAt;
    }
    return latest;
}

/** The filters of the wantlist page. */
export interface WantFilters {
    query: string;
    /** A format name, or `all`. */
    format: string;
    /** Only wants with at least one copy for sale as of the last price check. */
    forSaleOnly: boolean;
    /** Only wants kept in Musivault, not copied from Discogs. */
    musivaultOnly: boolean;
    /** Leave out wants whose exact release is already in the collection. */
    hideOwned: boolean;
}

export const ALL_FORMATS = 'all';

/**
 * The conditions of the owned copies as `media / sleeve`, one entry per copy that has any; empty when the
 * wanted release is not owned or no condition was set.
 */
export function ownedConditions(want: WantItem): string[] {
    return (want.owned?.copies ?? [])
        .map(copy => [copy.mediaCondition, copy.sleeveCondition].filter(Boolean).join(' / '))
        .filter(Boolean);
}

/** The formats present on the wantlist, the most common first. */
export function wantFormats(wants: readonly WantItem[]): string[] {
    const counts = new Map<string, number>();
    for (const want of wants) if (want.format) counts.set(want.format, (counts.get(want.format) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([format]) => format);
}

/** The wants that pass every filter: the text search (see `filterWants`), the format, and the two switches. */
export function applyWantFilters(wants: readonly WantItem[], filters: WantFilters): WantItem[] {
    return filterWants(wants, filters.query).filter(want =>
        (filters.format === ALL_FORMATS || want.format === filters.format)
        && (!filters.forSaleOnly || (want.market?.forSale ?? 0) > 0)
        && (!filters.musivaultOnly || want.origin === 'musivault')
        && (!filters.hideOwned || !want.owned)
    );
}
