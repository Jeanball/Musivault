import mongoose from 'mongoose';
import WantItem, { IWantItem } from '../models/WantItem';
import CollectionItem from '../models/CollectionItem';
import type { IUser } from '../models/User';
import { normalizeString, stripArtistSuffixes } from '../utils/discogs.utils';
import { hasEncryptionKey } from '../utils/crypto.utils';
import { getReleaseDetails } from './discogs.service';

/**
 * Whether the user's Discogs wantlist can be read (it is copied by "Check now"): `unavailable` (the server has no
 * `ENCRYPTION_KEY`, so Discogs accounts can't be connected; checked first, as a stored connection can't be used then),
 * `notConnected` (no account, or sync switched off), `needsReconnect` (Discogs rejected the stored token), or `connected`.
 * Read from the server settings and the stored connection; Discogs is not called.
 */
export type WantlistConnection = 'connected' | 'needsReconnect' | 'notConnected' | 'unavailable';

export function connectionOf(user: IUser): WantlistConnection {
    if (!hasEncryptionKey()) return 'unavailable';
    if (!user.discogs?.enabled) return 'notConnected';
    return user.discogs.needsReconnect ? 'needsReconnect' : 'connected';
}

/** A collection item reduced to what the ownership comparison needs. */
export interface OwnedItem {
    itemId: string;
    /** Discogs release id of the item's album; missing on manually added albums. */
    discogsId?: number;
    artist: string;
    title: string;
    mediaCondition?: string;
    sleeveCondition?: string;
}

/** A want that is already in the collection: this exact release, with the condition of each copy. */
export interface WantOwned {
    /** The first copy, to link to. */
    itemId: string;
    copies: { mediaCondition?: string; sleeveCondition?: string }[];
}

export type WantWithOwnership<T> = T & {
    /** This exact release is in the collection. */
    owned?: WantOwned;
    /** Collection records with the same artist and title but another release (not set when `owned` is). */
    otherPressings?: number;
};

const albumKey = (artist: string, title: string) => `${normalizeString(stripArtistSuffixes(artist))}|${normalizeString(title)}`;

/**
 * Relate wants to the collection, so the page can say "you have this" or "you have another pressing".
 * - `owned`: an item whose album is this very release (a copy in better condition may still be wanted, so
 *   nothing is removed; the copies' conditions are listed).
 * - `otherPressings`: items with the same normalized artist and title but another release. A guess: albums
 *   don't store their Discogs master, so a retitled pressing is missed. Not set for a want that is owned.
 * Pure; never changes its input.
 */
export function withOwnership<T extends { releaseId: number; artist: string; title: string }>(
    wants: readonly T[],
    items: readonly OwnedItem[]
): WantWithOwnership<T>[] {
    const byRelease = new Map<number, OwnedItem[]>();
    const byAlbum = new Map<string, OwnedItem[]>();
    for (const item of items) {
        if (item.discogsId !== undefined) byRelease.set(item.discogsId, [...(byRelease.get(item.discogsId) ?? []), item]);
        const key = albumKey(item.artist, item.title);
        byAlbum.set(key, [...(byAlbum.get(key) ?? []), item]);
    }
    return wants.map(want => {
        const exact = byRelease.get(want.releaseId);
        if (exact?.length) {
            return {
                ...want,
                owned: {
                    itemId: exact[0].itemId,
                    copies: exact.map(({ mediaCondition, sleeveCondition }) => ({ mediaCondition, sleeveCondition }))
                }
            };
        }
        const others = (byAlbum.get(albumKey(want.artist, want.title)) ?? []).filter(item => item.discogsId !== want.releaseId);
        return others.length ? { ...want, otherPressings: others.length } : { ...want };
    });
}

/** The user's collection as the ownership comparison reads it. */
async function loadOwnedItems(userId: mongoose.Types.ObjectId): Promise<OwnedItem[]> {
    const items = await CollectionItem.find({ user: userId })
        .populate<{ album: { discogsId?: number; title: string; artist: string } | null }>('album', 'discogsId title artist')
        .select('album mediaCondition sleeveCondition')
        .lean();
    return items
        .filter(item => item.album)
        .map(item => ({
            itemId: String(item._id),
            discogsId: item.album!.discogsId,
            artist: item.album!.artist,
            title: item.album!.title,
            mediaCondition: item.mediaCondition || undefined,
            sleeveCondition: item.sleeveCondition || undefined
        }));
}

/** The user's wants, newest on the wantlist first, each with what the collection already has of it. */
export async function listWants(userId: mongoose.Types.ObjectId): Promise<WantWithOwnership<IWantItem>[]> {
    const [wants, items] = await Promise.all([
        WantItem.find({ user: userId }).sort({ dateAdded: -1 }).lean<IWantItem[]>(),
        loadOwnedItems(userId)
    ]);
    return withOwnership(wants, items);
}

/** A want as the pages read it. */
export type WantStatus = { _id: mongoose.Types.ObjectId; origin: 'discogs' | 'musivault' } | null;

/** Whether the release is on the user's wantlist, and where the want comes from. */
export async function getWantStatus(userId: mongoose.Types.ObjectId, releaseId: number): Promise<WantStatus> {
    return WantItem.findOne({ user: userId, releaseId }).select('origin').lean<WantStatus>();
}

/**
 * Put a release on the user's wantlist, kept only in Musivault (`origin: 'musivault'`). The release data
 * comes from Discogs. Does nothing when it is already there, so the call can be repeated.
 * @throws what the Discogs lookup throws, e.g. a 404 for a release that doesn't exist
 */
export async function addWant(userId: mongoose.Types.ObjectId, releaseId: number): Promise<{ want: NonNullable<WantStatus>; created: boolean }> {
    const existing = await getWantStatus(userId, releaseId);
    if (existing) return { want: existing, created: false };

    const release = await getReleaseDetails(String(releaseId));
    const format = release.availableFormats[0];
    const label = release.labels[0];
    try {
        const created = await WantItem.create({
            user: userId,
            releaseId,
            masterId: release.master_id || undefined,
            artist: stripArtistSuffixes(release.artist),
            title: release.title,
            year: Number(release.year) || undefined,
            cover: release.cover_image || undefined,
            format: format?.name,
            formatDescriptions: format?.descriptions ?? [],
            label: label?.name,
            catno: label?.catno && label.catno !== 'none' ? label.catno : undefined,
            genres: release.genres,
            styles: release.styles,
            dateAdded: new Date(),
            origin: 'musivault'
        });
        return { want: { _id: created._id as mongoose.Types.ObjectId, origin: 'musivault' }, created: true };
    } catch (error) {
        // Two requests at once: the other one won, which is the same outcome.
        if ((error as { code?: number }).code === 11000) {
            const raced = await getWantStatus(userId, releaseId);
            if (raced) return { want: raced, created: false };
        }
        throw error;
    }
}

/**
 * Remove a want the user kept only in Musivault. One copied from Discogs is refused (`fromDiscogs`): it
 * would come back with the next update, so it has to be removed on Discogs.
 */
export async function removeWant(userId: mongoose.Types.ObjectId, wantId: string): Promise<'removed' | 'notFound' | 'fromDiscogs'> {
    if (!mongoose.isValidObjectId(wantId)) return 'notFound';
    const want = await WantItem.findOne({ _id: wantId, user: userId }).select('origin').lean<WantStatus>();
    if (!want) return 'notFound';
    if (want.origin !== 'musivault') return 'fromDiscogs';
    await WantItem.deleteOne({ _id: wantId, user: userId });
    return 'removed';
}
