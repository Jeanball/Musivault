import type { WantItem } from '../types/wantlist.types';
import { getSearchTermGroups, matchesSearchGroups } from './search';
import { compareArtistNames } from './artistSort';

export type WantSort = 'added' | 'artist' | 'title' | 'year';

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
 * The wants in the chosen order, as a new array. `added` is the newest on the Discogs wantlist first;
 * `artist` and `title` are A to Z, and several pressings of one album end up together; `year` is oldest
 * first, wants without a year last. Ties fall back to artist, then title.
 */
export function sortWants(wants: readonly WantItem[], sort: WantSort, ignoreLeadingArticle = false): WantItem[] {
    const byArtist = (a: WantItem, b: WantItem) => compareArtistNames(a.artist, b.artist, ignoreLeadingArticle);
    const compare: Record<WantSort, (a: WantItem, b: WantItem) => number> = {
        added: (a, b) => b.dateAdded.localeCompare(a.dateAdded) || byArtist(a, b) || byTitle(a, b),
        artist: (a, b) => byArtist(a, b) || byTitle(a, b) || (a.year ?? 0) - (b.year ?? 0),
        title: (a, b) => byTitle(a, b) || byArtist(a, b),
        year: (a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || byArtist(a, b) || byTitle(a, b)
    };
    return [...wants].sort(compare[sort]);
}
