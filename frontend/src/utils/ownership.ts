import { parseTitle, stripDiscogsSuffix } from './formatters';
import { foldForSearch } from './search';
import type { CollectionItem } from '../types/collection.types';
import type { FormatDetails } from '../types/album.types';
import type { DiscogsResult } from '../types/discogs.types';

/** The user's collection indexed for "do I own this?": by Discogs release, and by Discogs master, and by title (then checked by artist). */
export interface OwnedIndex {
    byRelease: Map<number, CollectionItem[]>;
    byMaster: Map<number, CollectionItem[]>;
    byTitle: Map<string, CollectionItem[]>;
}

/** A title folded to bare letters and digits, for comparing spellings. */
export const titleKey = (title: string): string => foldForSearch(title);

/**
 * The artists of an album as folded names, without Discogs' "(2)" suffix. An album by several artists (a split) is
 * stored with them joined by ", " and Discogs shows them with " / ", so both are separators; "AC/DC" is one name.
 */
export const artistKeys = (artist: string): string[] =>
    artist.split(/\s*,\s*|\s+\/\s+/).map(name => foldForSearch(stripDiscogsSuffix(name))).filter(Boolean);

/**
 * Whether two artist lists share an artist. A split is stored under all of its artists, but an artist's page lists it
 * under that one artist, so equal text would miss it.
 */
export const sharesArtist = (a: string, b: string): boolean => {
    const names = new Set(artistKeys(a));
    return artistKeys(b).some(name => names.has(name));
};

/** Identifies a format the way the server tells two copies apart: name, descriptions and text. */
export const formatKey = (format: Pick<FormatDetails, 'name' | 'descriptions' | 'text'>): string =>
    [format.name, (format.descriptions ?? []).join(','), format.text ?? ''].join('|');

export function buildOwnedIndex(items: readonly CollectionItem[]): OwnedIndex {
    const byRelease = new Map<number, CollectionItem[]>();
    const byMaster = new Map<number, CollectionItem[]>();
    const byTitle = new Map<string, CollectionItem[]>();
    for (const item of items) {
        const { discogsId, masterId, title } = item.album;
        if (masterId) byMaster.set(masterId, [...(byMaster.get(masterId) ?? []), item]);
        if (discogsId !== undefined) byRelease.set(discogsId, [...(byRelease.get(discogsId) ?? []), item]);
        const key = titleKey(title);
        byTitle.set(key, [...(byTitle.get(key) ?? []), item]);
    }
    return { byRelease, byMaster, byTitle };
}

/**
 * What the collection holds of a release: `exact` are the copies of this very Discogs release (reliable, by id;
 * one per format), `others` are other releases of the same album (see `matchAlbum`).
 */
export function matchRelease(
    index: OwnedIndex, releaseId: number, artist: string, title: string, formats?: readonly string[], masterId?: number
): { exact: CollectionItem[]; others: CollectionItem[] } {
    const exact = index.byRelease.get(releaseId) ?? [];
    const exactIds = new Set(exact.map(item => item._id));
    const others = matchAlbum(index, artist, title, formats, masterId).filter(item => !exactIds.has(item._id));
    return { exact, others };
}

/** The size of a record, as Discogs tags it: 7", 10", 12" or LP (an LP is a 12"). Empty for CDs and the like. */
const forms = (tags: readonly string[]): Set<string> =>
    new Set(tags.map(tag => tag.trim().toLowerCase()).filter(tag => /^\d+"$|^lp$/.test(tag)).map(tag => (tag === 'lp' ? '12"' : tag)));

/** Discogs tags (also in their short form, "Smplr") for pressings that are not the retail album. */
const PROMO_TAGS = new Set(['promo', 'sampler', 'smplr', 'test pressing']);

/** Whether any of these Discogs format tags marks a promo, sampler or test pressing. */
export const hasPromoTag = (tags: readonly string[]): boolean => tags.some(tag => PROMO_TAGS.has(tag.trim().toLowerCase()));

/**
 * The format tags of a master, from the tags of each of its versions. A master holds its promos next to the
 * retail pressings, so promo tags are only kept when every version is one (a master of nothing but promos).
 */
export function masterFormatTags(versionTags: readonly (readonly string[])[]): string[] {
    const allPromo = versionTags.length > 0 && versionTags.every(hasPromoTag);
    const tags = new Set<string>();
    versionTags.flat().forEach(tag => {
        if (tag && (allPromo || !PROMO_TAGS.has(tag.trim().toLowerCase()))) tags.add(tag);
    });
    return [...tags];
}

/**
 * Whether a copy can belong to a release or master with these Discogs format tags ("Vinyl", "7\"", "LP"…): the
 * size of a record must not contradict them. Two masters can share artist, title and year while one is the LP and
 * the other the 7", so the title alone would give an LP the 7"s too. Only the size is compared, not the medium: a
 * master's search tags are those of its main release only, so a master whose main release is the CD says "CD" and
 * would hide the vinyl of the same album. A promo, sampler or test pressing is a record of its own, not the album: a
 * hit tagged so is only matched by copies that are promos too. No tags, or none that say either, rules nothing out.
 */
export function copyFitsFormats(copy: CollectionItem, formats: readonly string[] = []): boolean {
    if (hasPromoTag(formats) && !hasPromoTag(copy.format.descriptions ?? [])) return false;
    const wantedForms = forms(formats);
    const ownForms = forms(copy.format.descriptions ?? []);
    return wantedForms.size === 0 || ownForms.size === 0 || [...ownForms].some(form => wantedForms.has(form));
}

/**
 * Copies of an album, whatever the release: those with this Discogs `masterId`, and those with the same title and
 * a shared artist. The master finds a pressing that is titled differently; the title is a guess, and covers records
 * whose master isn't known. `formats` only filters the title matches (see `copyFitsFormats`): a shared master
 * already says it is the same album.
 */
export function matchAlbum(
    index: OwnedIndex, artist: string, title: string, formats?: readonly string[], masterId?: number
): CollectionItem[] {
    const sameMaster = (masterId && index.byMaster.get(masterId)) || [];
    const sameTitle = (index.byTitle.get(titleKey(title)) ?? [])
        .filter(item => sharesArtist(item.album.artist, artist) && copyFitsFormats(item, formats));
    return [...new Set([...sameMaster, ...sameTitle])];
}

/** Whether one of these copies is in this format: the server refuses a second copy of the same release and format. */
export const ownsFormat = (copies: readonly CollectionItem[], format: Pick<FormatDetails, 'name' | 'descriptions' | 'text'>): boolean =>
    copies.some(copy => formatKey(copy.format) === formatKey(format));

/**
 * What the collection holds of a record found on Discogs: `owned` this very release (reliable, by Discogs id),
 * `other` another pressing of the same album, `album` copies of an album found only by artist and title. The last
 * two can be guesses, since a copy's Discogs master isn't always known.
 */
export type Ownership = { kind: 'owned' | 'other' | 'album'; count: number };

/**
 * What the collection holds of a search hit. A release hit is compared by its id, then by artist and title for
 * other pressings; a master hit stands for every pressing, so it is compared by its master id, then by artist and
 * title. A copy found only by title is not counted when its format contradicts the hit's tags (a 7" is not the LP).
 * `artistName` is for a list that doesn't carry the artist in each title (an artist's page).
 */
export function ownershipOfResult(index: OwnedIndex, result: DiscogsResult, artistName?: string): Ownership | null {
    const parsed = parseTitle(result.title);
    const artist = artistName ?? parsed.artist;
    const title = artistName === undefined ? parsed.album : result.title;
    if (result.type === 'master') {
        const copies = matchAlbum(index, artist, title, result.format, result.id);
        return copies.length ? { kind: 'album', count: copies.length } : null;
    }
    const { exact, others } = matchRelease(index, result.id, artist, title, result.format, result.master_id);
    if (exact.length) return { kind: 'owned', count: exact.length };
    return others.length ? { kind: 'other', count: others.length } : null;
}
