import axios from 'axios';
import mongoose from 'mongoose';
import Album from '../models/Album';
import CollectionItem from '../models/CollectionItem';
import DiscogsSyncReport, {
    IDiscogsReportFlag,
    IDiscogsReportItem,
    IDiscogsReportMerged,
    IDiscogsReportRelease,
    IDiscogsReportUpdated,
    IDiscogsSyncReport,
    DiscogsUpdatedField
} from '../models/DiscogsSyncReport';
import User, { IUser } from '../models/User';
import type { ILabel } from '../models/Album';
import { logger } from '../config/logger.config';
import { DiscogsCollectionPage, DiscogsCollectionRelease, DiscogsWantEntry } from '../types/discogs.types';
import { compareWantlist, fetchWantlist, loadWants, syncKnownWants, wantFieldsOf, wantReportRow, WantlistComparison } from './wantlistSync.service';
import { hasAlbumOverrides } from '../utils/albumOverrides.utils';
import { decryptSecret } from '../utils/crypto.utils';
import { discogsRequest, normalizeString, parseDiscogsCondition, stripArtistSuffixes, withRateLimitRetry } from '../utils/discogs.utils';

const PAGE_SIZE = 100;
/** Added dates closer than this are the same day for our purposes (timezones, import time of day). */
export const DATE_TOLERANCE_MS = 24 * 60 * 60 * 1000;

/**
 * Thrown by `startCheck` (and the wantlist refresh) when the user can't start a Discogs job; `code` is what
 * the API reports. `busy`: the user already has a check or an apply running. `unavailable`: the server has no Discogs credentials to use.
 */
export class DiscogsCheckError extends Error {
    constructor(readonly code: 'notConnected' | 'needsReconnect' | 'busy' | 'unavailable', message: string) {
        super(message);
    }
}

/**
 * A Musivault item reduced to what the comparison needs. `discogsId` is missing on manually added albums;
 * `instanceId` is the Discogs collection entry the item was linked to by an earlier apply, if any.
 */
export interface ComparableItem extends IDiscogsReportItem {
    addedAt: Date;
    instanceId?: number;
    /** The rest of the shared album's compared data; without it the item is never reported as updated. */
    album?: { genres?: string[]; styles?: string[]; labels?: Pick<ILabel, 'name' | 'catno'>[] };
    /** The user has local edits of the album data. */
    locallyModified?: boolean;
}

export interface InstanceLink {
    itemId: mongoose.Types.ObjectId;
    instanceId: number;
}

export interface ComparisonResult {
    matched: number;
    dateDiffers: number;
    /** The matched items with the Discogs entry (the earliest copy) they matched, for the apply step. */
    matchedItems: { itemId: mongoose.Types.ObjectId; release: IDiscogsReportRelease }[];
    /** Matched items whose Discogs collection entry is beyond doubt and not stored yet, to be saved. */
    clearLinks: InstanceLink[];
    flags: IDiscogsReportFlag[];
    newOnDiscogs: IDiscogsReportRelease[];
    merged: IDiscogsReportMerged[];
    onlyInMusivault: IDiscogsReportItem[];
    /** Items matched by release id whose release details changed on Discogs. */
    updated: IDiscogsReportUpdated[];
}

function releaseOf(entry: DiscogsCollectionRelease): IDiscogsReportRelease {
    const info = entry.basic_information;
    const field = (id: number) => entry.notes?.find(n => n.field_id === id)?.value;
    return {
        releaseId: entry.id,
        instanceId: entry.instance_id,
        artist: stripArtistSuffixes((info.artists ?? []).map(a => a.name).join(', ')),
        title: info.title,
        year: info.year || undefined,
        thumb: info.thumb || undefined,
        format: info.formats?.[0]?.name,
        dateAdded: new Date(entry.date_added),
        mediaCondition: parseDiscogsCondition(field(1)),
        sleeveCondition: parseDiscogsCondition(field(2), { sleeve: true })
    };
}

const pairKey = (artist: string, title: string) => `${normalizeString(artist)}|${normalizeString(title)}`;

/** The same format, compared by name ignoring case; an item with no format fits any. */
function formatFits(item: ComparableItem, entry: DiscogsCollectionRelease): boolean {
    const itemFormat = item.format?.toLowerCase();
    return !itemFormat || !!entry.basic_information.formats?.some(f => f.name.toLowerCase() === itemFormat);
}

/** The same year, compared only when both sides have one (Discogs reports 0 for "unknown"). */
function yearFits(item: ComparableItem, entry: DiscogsCollectionRelease): boolean {
    const itemYear = Number(item.year);
    const releaseYear = entry.basic_information.year;
    return !(itemYear && releaseYear && itemYear !== releaseYear);
}

const reportItem = ({
    addedAt: _addedAt, instanceId: _instanceId, album: _album, locallyModified: _locallyModified, ...item
}: ComparableItem): IDiscogsReportItem => item;

/**
 * Text as the update comparison sees it. Case is ignored because the collection list and the release can
 * spell the same name differently ("Warzone" and "WarZone"), which no refresh would settle.
 */
const fold = (text: string) => text.toLowerCase();

const asSet = (values: string[]) => JSON.stringify([...new Set(values.map(fold))].sort());

/** Labels as comparable text. Discogs writes "none" for a missing catalog number. */
const labelKeys = (labels: Pick<ILabel, 'name' | 'catno'>[]) => labels.map(label => {
    const catno = (label.catno ?? '').trim();
    return `${(label.name ?? '').trim()}|${catno.toLowerCase() === 'none' ? '' : catno}`;
});

/**
 * The album fields that differ between an item's shared album and its entry in the Discogs collection
 * list, ignoring case and list order. A field Discogs leaves empty never counts: that is more likely incomplete data than a removal.
 * The list has no tracklist, and covers can't be compared with the local copies, so neither is checked. Pure.
 */
function changedFields(item: ComparableItem, entry: DiscogsCollectionRelease): DiscogsUpdatedField[] {
    const { album } = item;
    if (!album) return [];
    const info = entry.basic_information;
    const listDiffers = (mine: string[] | undefined, theirs: string[] | undefined) =>
        !!theirs?.length && asSet(mine ?? []) !== asSet(theirs);
    const artist = stripArtistSuffixes((info.artists ?? []).map(a => a.name).join(', '));
    const differs: Record<DiscogsUpdatedField, boolean> = {
        title: !!info.title && fold(info.title) !== fold(item.title),
        artist: !!artist && fold(artist) !== fold(item.artist),
        year: !!info.year && String(info.year) !== String(item.year ?? ''),
        genres: listDiffers(album.genres, info.genres),
        styles: listDiffers(album.styles, info.styles),
        labels: listDiffers(labelKeys(album.labels ?? []), labelKeys(info.labels ?? []))
    };
    return (Object.keys(differs) as DiscogsUpdatedField[]).filter(field => differs[field]);
}

/**
 * Relate the items left "only in Musivault" to what they might be, for the user to judge (see
 * `IDiscogsReportFlag`). At most one flag per item, the surest first: its own Discogs entry on another
 * item's release, then a look-alike item that already has a release, then a look-alike new release.
 * Look-alike means the same normalized artist and title and a fitting format. Items without a Discogs id
 * (manual albums) are not flagged: Discogs can't have moved them. Pure.
 */
function findFlags(
    leftovers: ComparableItem[],
    items: ComparableItem[],
    newReleases: IDiscogsReportRelease[],
    discogs: { earliestByRelease: Map<number, DiscogsCollectionRelease>; byInstance: Map<number, DiscogsCollectionRelease>; copies: Map<number, number> }
): IDiscogsReportFlag[] {
    const { earliestByRelease, byInstance, copies } = discogs;
    const claimedMoves = new Set<number>();
    const keyOf = (item: ComparableItem) => pairKey(item.artist, item.title);

    return leftovers.flatMap((comparable): IDiscogsReportFlag[] => {
        if (comparable.discogsId === undefined) return [];
        const item = reportItem(comparable);

        const own = comparable.instanceId !== undefined ? byInstance.get(comparable.instanceId) : undefined;
        const holder = own && items.find(i => i.itemId !== comparable.itemId && i.discogsId === own.id);
        if (own && holder) {
            const kind = (copies.get(own.id) ?? 0) > 1 ? 'sharedRelease' : 'possibleDuplicate';
            return [{ kind, item, release: releaseOf(own), other: reportItem(holder) }];
        }

        for (const other of items) {
            if (other.itemId === comparable.itemId || other.discogsId === undefined || keyOf(other) !== keyOf(comparable)) continue;
            const entry = earliestByRelease.get(other.discogsId);
            if (entry && copies.get(entry.id) === 1 && formatFits(comparable, entry)) {
                return [{ kind: 'possibleDuplicate', item, release: releaseOf(entry), other: reportItem(other) }];
            }
        }

        const move = newReleases.find(release => {
            const entry = earliestByRelease.get(release.releaseId);
            return entry && !claimedMoves.has(release.releaseId) && pairKey(release.artist, release.title) === keyOf(comparable)
                && formatFits(comparable, entry) && !yearFits(comparable, entry);
        });
        if (!move) return [];
        claimedMoves.add(move.releaseId);
        return [{ kind: 'possibleMove', item, release: move }];
    });
}

/**
 * Compare a user's Discogs collection with their Musivault items. Pure: no I/O.
 *
 * An item is matched to Discogs in this order, each step only for items the one before left over:
 * 1. **A moved instance id.** The item's stored `instanceId` is a Discogs entry on another release than
 *    the item's, and no item has that release: Discogs moved the entry, so the release was merged. Exact
 *    (`match: 'instance'`). It comes first because the item's old release can still be in the collection
 *    through another copy, which is not this item's (#69). Instance ids are stored by the apply step, so
 *    this only works from then on. Only one item can claim a release.
 * 2. **Release id.** The item's album is in the Discogs collection. Never release + format, so an LP
 *    and a CD release of the same album stay separate, while an item matches its release whatever
 *    format Discogs lists. Several copies of one release count once; the earliest `date_added` is
 *    the one that counts.
 * 3. **The guess.** The same normalized artist and title, the same format (an item's LP never pairs with
 *    a CD or cassette release) and the same year when both are known, with a "new" Discogs entry. A
 *    guess (`match: 'guess'`), shown as "likely". Each Discogs entry is used at most once; when in doubt
 *    the item stays in `onlyInMusivault` and the release in `newOnDiscogs`.
 *
 * - `matched`: items matched by release id. `dateDiffers` counts those whose `addedAt` is more than
 *   a day from the Discogs `date_added` (e.g. everything a CSV import stamped with the import date).
 * - `clearLinks`: matched items with no stored instance id, where one item and one Discogs entry have that
 *   release and no item stores the entry's id. With several items or copies nothing is linked: a wrong
 *   link would later move the wrong record.
 * - `flags`: leftovers related to a release or another item, for the user to look at (see `findFlags`).
 *   Flagged rows stay in `onlyInMusivault` and `newOnDiscogs`.
 * - `updated`: items matched by release id whose release details differ (see `changedFields`). Items
 *   matched any other way are left out: relinking replaces their album anyway.
 * - `newOnDiscogs`: releases in Discogs that no item has and that no merge explains.
 * - `onlyInMusivault`: items left over, including manually added albums with no Discogs id.
 *
 * Empty inputs give empty results. Never throws and never touches the arguments.
 */
export function compareCollections(discogs: DiscogsCollectionRelease[], items: ComparableItem[]): ComparisonResult {
    const earliestByRelease = new Map<number, DiscogsCollectionRelease>();
    const byInstance = new Map<number, DiscogsCollectionRelease>();
    const copies = new Map<number, number>();
    for (const entry of discogs) {
        byInstance.set(entry.instance_id, entry);
        copies.set(entry.id, (copies.get(entry.id) ?? 0) + 1);
        const known = earliestByRelease.get(entry.id);
        if (!known || new Date(entry.date_added) < new Date(known.date_added)) {
            earliestByRelease.set(entry.id, entry);
        }
    }

    const itemReleaseIds = new Set(items.map(i => i.discogsId));
    const merged: IDiscogsReportMerged[] = [];
    const paired = new Set<number>();
    const unmoved: ComparableItem[] = [];
    for (const comparable of items) {
        const entry = comparable.instanceId !== undefined ? byInstance.get(comparable.instanceId) : undefined;
        // `itemReleaseIds` also rules out an entry that is still on the item's own release.
        if (entry && !itemReleaseIds.has(entry.id) && !paired.has(entry.id)) {
            merged.push({ item: reportItem(comparable), release: releaseOf(entry), match: 'instance' });
            paired.add(entry.id);
        } else {
            unmoved.push(comparable);
        }
    }

    let matched = 0;
    let dateDiffers = 0;
    const matchedItems: ComparisonResult['matchedItems'] = [];
    const unmatched: ComparableItem[] = [];
    const ownedReleaseIds = new Set<number>();
    const updated: IDiscogsReportUpdated[] = [];

    for (const item of unmoved) {
        const entry = item.discogsId !== undefined ? earliestByRelease.get(item.discogsId) : undefined;
        if (!entry) {
            unmatched.push(item);
            continue;
        }
        matched++;
        ownedReleaseIds.add(entry.id);
        matchedItems.push({ itemId: item.itemId, release: releaseOf(entry) });
        const fields = changedFields(item, entry);
        if (fields.length > 0) {
            updated.push({ item: reportItem(item), fields, locallyModified: !!item.locallyModified });
        }
        if (Math.abs(item.addedAt.getTime() - new Date(entry.date_added).getTime()) > DATE_TOLERANCE_MS) {
            dateDiffers++;
        }
    }

    const candidates = new Map<string, DiscogsCollectionRelease[]>();
    const newOnDiscogs: IDiscogsReportRelease[] = [];
    for (const entry of earliestByRelease.values()) {
        if (ownedReleaseIds.has(entry.id) || paired.has(entry.id)) continue;
        const release = releaseOf(entry);
        newOnDiscogs.push(release);
        const key = pairKey(release.artist, release.title);
        candidates.set(key, [...(candidates.get(key) ?? []), entry]);
    }

    const onlyInMusivault: IDiscogsReportItem[] = [];
    for (const comparable of unmatched) {
        const item = reportItem(comparable);
        const options = candidates.get(pairKey(item.artist, item.title)) ?? [];
        const index = options.findIndex(entry => formatFits(comparable, entry) && yearFits(comparable, entry));
        if (index === -1) {
            onlyInMusivault.push(item);
            continue;
        }
        const [entry] = options.splice(index, 1);
        merged.push({ item, release: releaseOf(entry), match: 'guess' });
        paired.add(entry.id);
    }

    const storedInstanceIds = new Set(items.map(i => i.instanceId));
    const clearLinks = unmoved.flatMap(item => {
        const entry = item.discogsId !== undefined ? earliestByRelease.get(item.discogsId) : undefined;
        const isClear = entry
            && item.instanceId === undefined
            && copies.get(entry.id) === 1
            && items.filter(other => other.discogsId === entry.id).length === 1
            && !storedInstanceIds.has(entry.instance_id);
        return isClear ? [{ itemId: item.itemId, instanceId: entry.instance_id }] : [];
    });

    const stillNew = newOnDiscogs.filter(r => !paired.has(r.releaseId));
    const leftoverIds = new Set(onlyInMusivault.map(i => i.itemId));
    const flags = findFlags(
        items.filter(i => leftoverIds.has(i.itemId)), items, stillNew, { earliestByRelease, byInstance, copies }
    );

    return {
        matched,
        dateDiffers,
        matchedItems,
        clearLinks,
        flags,
        newOnDiscogs: stillNew,
        merged,
        onlyInMusivault,
        updated
    };
}

/**
 * Log the merges found by stored instance id. Each one is proof that Discogs kept the entry's instance id
 * when it merged the releases, which is what the exact matching relies on.
 */
export function logConfirmedMerges(result: ComparisonResult, context: string): void {
    for (const { item, release } of result.merged.filter(m => m.match === 'instance')) {
        logger.info(
            { itemId: String(item.itemId), oldReleaseId: item.discogsId, newReleaseId: release.releaseId, instanceId: release.instanceId },
            `[${context}] Discogs merged a release: the stored instance id now belongs to another release`
        );
    }
}

/**
 * Thrown by `resolveToken` when the stored token can't be used at all: `ENCRYPTION_KEY` was lost or changed,
 * the stored value is damaged, or the server's `DISCOGS_PAT` was removed. Discogs was never asked, so unlike a
 * 401 the cause is on this side, but the fix for the user is the same: connect again.
 */
export class StoredTokenError extends Error {}

/**
 * The token to call Discogs with for this user: the instance PAT for `server`, their own for `own`.
 * @throws StoredTokenError when there is no token to return or the stored one can't be decrypted
 */
export function resolveToken(user: IUser): string {
    const discogs = user.discogs;
    let token: string | undefined | false;
    try {
        token = discogs?.source === 'server'
            ? process.env.DISCOGS_PAT
            : discogs?.tokenEncrypted && decryptSecret(discogs.tokenEncrypted);
    } catch {
        throw new StoredTokenError('The stored Discogs token can\'t be decrypted');
    }
    if (!token) {
        throw new StoredTokenError('No Discogs token available');
    }
    return token;
}

function fetchPage(username: string, token: string, page: number): Promise<DiscogsCollectionPage> {
    return withRateLimitRetry(
        () => discogsRequest<DiscogsCollectionPage>(
            `/users/${encodeURIComponent(username)}/collection/folders/0/releases`,
            { sort: 'added', sort_order: 'asc', per_page: PAGE_SIZE, page },
            { token, applyRateLimit: page > 1 }
        ),
        { context: `collection page ${page}` }
    );
}

/** The user's items as the comparison reads them. Items whose album is gone are left out. */
export async function loadItems(userId: mongoose.Types.ObjectId): Promise<ComparableItem[]> {
    const items = await CollectionItem.find({ user: userId })
        .populate<{ album: { discogsId?: number; title: string; artist: string; year: string } & NonNullable<ComparableItem['album']> }>(
            'album', 'discogsId title artist year genres styles labels'
        )
        .lean();
    return items
        .filter(item => item.album)
        .map(item => ({
            itemId: item._id as mongoose.Types.ObjectId,
            artist: item.album.artist,
            title: item.album.title,
            year: item.album.year,
            format: item.format?.name,
            discogsId: item.album.discogsId,
            addedAt: item.addedAt,
            instanceId: item.discogsInstanceId ?? undefined,
            album: { genres: item.album.genres, styles: item.album.styles, labels: item.album.labels },
            locallyModified: hasAlbumOverrides(item.albumOverrides)
        }));
}

/**
 * Read the user's whole Discogs collection, one call per 100 releases, calling `onPage` after each.
 * @throws if the account was disconnected, no token is available, or Discogs fails (a 401 means the token was rejected)
 */
export async function fetchCollection(
    userId: mongoose.Types.ObjectId,
    onPage?: (page: number, pages: number) => Promise<void>
): Promise<DiscogsCollectionRelease[]> {
    const user = await User.findById(userId).select('+discogs.tokenEncrypted');
    if (!user?.discogs) throw new Error('Discogs account was disconnected');
    const { username } = user.discogs;
    const token = resolveToken(user);

    const releases: DiscogsCollectionRelease[] = [];
    let page = 1;
    let pages = 1;
    do {
        const data = await fetchPage(username, token, page);
        pages = data.pagination.pages;
        releases.push(...data.releases);
        await onPage?.(page, pages);
        page++;
    } while (page <= pages);
    return releases;
}

/**
 * Save the Discogs entry of items that have none stored, so a later merge is found exactly. Writes only
 * `discogsInstanceId`, and never over an id that is already there.
 */
export async function storeInstanceLinks(userId: mongoose.Types.ObjectId, links: InstanceLink[]): Promise<void> {
    if (links.length === 0) return;
    await CollectionItem.bulkWrite(links.map(l => ({
        updateOne: {
            filter: { _id: l.itemId, user: userId, discogsInstanceId: null },
            update: { $set: { discogsInstanceId: l.instanceId } }
        }
    })));
}

/**
 * Keep the master id of albums in the user's Discogs collection as Discogs has it now: filled in for records
 * saved without one, moved when Discogs moved the release, removed when it has no master any more. Writes only
 * `masterId`, without asking: it changes nothing the user sees on a record, only what "do I own this?" finds.
 * Albums are shared, so this serves every user who has the release. No Discogs calls of its own.
 */
export async function storeMasterIds(releases: DiscogsCollectionRelease[]): Promise<void> {
    const masters = new Map<number, number>();
    for (const { id, basic_information: info } of releases) {
        if (info.master_id !== undefined) masters.set(id, info.master_id);
    }
    if (masters.size === 0) return;
    await Album.bulkWrite([...masters].map(([discogsId, masterId]) => ({
        updateOne: masterId
            ? { filter: { discogsId, masterId: { $ne: masterId } }, update: { $set: { masterId } } }
            : { filter: { discogsId, masterId: { $exists: true } }, update: { $unset: { masterId: 1 as const } } }
    })));
}

/**
 * Read the user's Discogs wantlist and compare it with their wants. Unlike the collection, a failure here
 * does not fail the job: it returns null, so the collection result is kept and the report says the wantlist
 * could not be read.
 * @throws only when Discogs rejected the token (401) or it can't be used (`StoredTokenError`), which fails the collection read just the same
 */
export async function readWantlist(userId: mongoose.Types.ObjectId): Promise<{ entries: DiscogsWantEntry[]; comparison: WantlistComparison } | null> {
    try {
        const user = await User.findById(userId).select('+discogs.tokenEncrypted');
        if (!user?.discogs) throw new Error('Discogs account was disconnected');
        const entries = await fetchWantlist(user.discogs.username, resolveToken(user));
        return { entries, comparison: compareWantlist(entries, await loadWants(userId)) };
    } catch (error) {
        if (error instanceof StoredTokenError || (axios.isAxiosError(error) && error.response?.status === 401)) throw error;
        logger.warn({ err: error, userId: String(userId) }, '[DiscogsCheck] Could not read the wantlist');
        return null;
    }
}

/** The wantlist section of a report: the comparison, or `failed` when the wantlist could not be read. */
function wantlistSection(comparison: WantlistComparison | null) {
    if (!comparison) {
        return { status: 'failed' as const, total: 0, newOnDiscogs: [], noLongerOnDiscogs: [], localOnly: 0, newCount: 0, removedCount: 0 };
    }
    const newOnDiscogs = comparison.newOnDiscogs.map(entry => wantReportRow(wantFieldsOf(entry)));
    return {
        status: 'completed' as const,
        total: comparison.total,
        newOnDiscogs,
        noLongerOnDiscogs: comparison.noLongerOnDiscogs,
        localOnly: comparison.localOnly,
        newCount: newOnDiscogs.length,
        removedCount: comparison.noLongerOnDiscogs.length
    };
}

/**
 * Store a comparison as the user's report, replacing the previous result (the apply state is kept).
 * `wantlist` is the wantlist comparison, `null` when it could not be read, or left out to keep the stored one.
 */
export async function saveResult(
    userId: mongoose.Types.ObjectId,
    releases: DiscogsCollectionRelease[],
    result: ComparisonResult,
    wantlist?: WantlistComparison | null
): Promise<void> {
    await DiscogsSyncReport.updateOne({ user: userId }, {
        $set: {
            status: 'completed',
            finishedAt: new Date(),
            counts: {
                discogs: new Set(releases.map(r => r.id)).size,
                matched: result.matched,
                newOnDiscogs: result.newOnDiscogs.length,
                merged: result.merged.length,
                onlyInMusivault: result.onlyInMusivault.length,
                dateDiffers: result.dateDiffers
            },
            newOnDiscogs: result.newOnDiscogs,
            merged: result.merged,
            onlyInMusivault: result.onlyInMusivault,
            flags: result.flags,
            updated: result.updated,
            ...(wantlist === undefined ? {} : { wantlist: wantlistSection(wantlist) })
        }
    });
}

/**
 * Whether the token was rejected (a 401 from Discogs) or can't be used (`StoredTokenError`, e.g. a lost
 * `ENCRYPTION_KEY`), in which case the connection is marked as needing a reconnect. Other failures, such as a
 * network error or a 429, are transient and leave the connection alone.
 */
export async function flagRejectedToken(userId: mongoose.Types.ObjectId, error: unknown): Promise<boolean> {
    const rejected = error instanceof StoredTokenError || (axios.isAxiosError(error) && error.response?.status === 401);
    if (rejected) {
        await User.updateOne({ _id: userId }, { $set: { 'discogs.needsReconnect': true } });
    }
    return rejected;
}

async function runCheck(userId: mongoose.Types.ObjectId): Promise<void> {
    try {
        await DiscogsSyncReport.updateOne({ user: userId }, { $set: { status: 'running' } });

        const releases = await fetchCollection(userId, (page, pages) =>
            DiscogsSyncReport.updateOne({ user: userId }, { $set: { progress: { page, pages } } }).then(() => undefined)
        );

        const result = compareCollections(releases, await loadItems(userId));
        logConfirmedMerges(result, 'DiscogsCheck');
        await storeInstanceLinks(userId, result.clearLinks);
        await storeMasterIds(releases);

        // The wantlist is read after the collection; if it can't be read the collection result stands.
        const wantlist = await readWantlist(userId);
        if (wantlist) await syncKnownWants(userId, wantlist.comparison.known);
        await saveResult(userId, releases, result, wantlist?.comparison ?? null);
        logger.info({
            userId: String(userId), releases: releases.length, linked: result.clearLinks.length,
            wantlist: wantlist ? wantlist.comparison.total : 'unreadable'
        }, '[DiscogsCheck] Completed');
    } catch (error) {
        const rejected = await flagRejectedToken(userId, error);
        logger.error({ err: error, userId: String(userId) }, '[DiscogsCheck] Failed');
        await DiscogsSyncReport.updateOne({ user: userId }, {
            $set: { status: 'error', errorCode: rejected ? 'needsReconnect' : 'failed', finishedAt: new Date() }
        });
    }
}

// One Discogs job (check or apply) at a time across the instance: Discogs rate-limits per IP,
// so every user shares one budget.
const activeUsers = new Set<string>();
let queue: Promise<void> = Promise.resolve();

/** Whether this user has a check or an apply queued or running. */
export function hasActiveJob(userId: mongoose.Types.ObjectId): boolean {
    return activeUsers.has(String(userId));
}

/**
 * Run `job` after the jobs already queued. The user counts as busy until it settles.
 * Returns a promise for when it has run; a job that throws doesn't block the ones after it.
 */
export function enqueueJob(userId: mongoose.Types.ObjectId, job: () => Promise<void>): Promise<void> {
    const key = String(userId);
    activeUsers.add(key);
    const run = queue
        .then(job)
        .finally(() => { activeUsers.delete(key); });
    queue = run.catch(() => undefined);
    return run;
}

/**
 * Start a read-only check of the user's Discogs collection against their items, in the background.
 * Checks run one at a time; extra ones wait with status `queued`. Returns the report straight away
 * (poll it with `getReport`). If this user already has a check queued or running, that report is
 * returned instead of starting another. Makes one Discogs call per 100 releases, paced by `RATE_LIMIT_MS`.
 * @throws DiscogsCheckError if no account is connected or it needs reconnecting
 */
export async function startCheck(userId: mongoose.Types.ObjectId): Promise<IDiscogsSyncReport> {
    return (await beginCheck(userId)).report;
}

/** `startCheck`, also handing back a promise for when the check has run (already settled if one was running). */
async function beginCheck(userId: mongoose.Types.ObjectId): Promise<{ report: IDiscogsSyncReport; finished: Promise<void> }> {
    const user = await User.findById(userId);
    if (!user?.discogs?.enabled) {
        throw new DiscogsCheckError('notConnected', 'No Discogs account is connected.');
    }
    if (user.discogs.needsReconnect) {
        throw new DiscogsCheckError('needsReconnect', 'Discogs no longer accepts the stored token.');
    }

    const existing = await DiscogsSyncReport.findOne({ user: userId });
    if (existing && hasActiveJob(userId)) {
        return { report: existing, finished: Promise.resolve() };
    }

    const report = await DiscogsSyncReport.findOneAndUpdate(
        { user: userId },
        {
            $set: {
                status: 'queued',
                startedAt: new Date(),
                progress: { page: 0, pages: 0 },
                username: user.discogs.username,
                counts: { discogs: 0, matched: 0, newOnDiscogs: 0, merged: 0, onlyInMusivault: 0, dateDiffers: 0 },
                newOnDiscogs: [],
                merged: [],
                onlyInMusivault: [],
                flags: [],
                updated: []
            },
            $unset: { errorCode: '', finishedAt: '', apply: '', wantlist: '' }
        },
        { upsert: true, new: true }
    );

    return { report, finished: enqueueJob(userId, () => runCheck(userId)) };
}

/** How a `checkAllUsers` run went. */
export interface CheckAllResult {
    /** Checks that completed. */
    checked: number;
    /** Checks that failed, including those where Discogs rejected the token. */
    failed: number;
    /** Users left out because a check or an apply of theirs was already running. */
    skipped: number;
}

/**
 * Check the Discogs collection of every user who has sync on and a working token, one after another
 * through the shared queue (so it never competes with a user's own check for Discogs' rate limit).
 * Read-only: it refreshes each user's report and never applies anything. A user whose check fails
 * doesn't stop the others; their report carries the error. Users that need reconnecting are not tried.
 * `onUser` is called before each check, with its position.
 */
export async function checkAllUsers(
    onUser?: (current: number, total: number, username: string) => void
): Promise<CheckAllResult> {
    const users = await User.find({ 'discogs.enabled': true, 'discogs.needsReconnect': { $ne: true } })
        .select('_id discogs.username');
    const result: CheckAllResult = { checked: 0, failed: 0, skipped: 0 };

    for (const [index, user] of users.entries()) {
        if (hasActiveJob(user._id)) {
            result.skipped++;
            continue;
        }
        onUser?.(index + 1, users.length, user.discogs?.username ?? '');
        try {
            const { finished } = await beginCheck(user._id);
            await finished;
            const report = await DiscogsSyncReport.findOne({ user: user._id });
            if (report?.status === 'completed') result.checked++;
            else result.failed++;
        } catch (error) {
            logger.warn({ err: error, userId: String(user._id) }, '[DiscogsCheck] Scheduled check could not start');
            result.failed++;
        }
    }
    return result;
}

/** What the last check left to act on, for the badge and the notice. */
export interface PendingSummary {
    finishedAt: Date;
    /** New records, without those a possible move is flagged for. */
    newOnDiscogs: number;
    merged: number;
    /** Rows flagged for the user to look at. */
    flagged: number;
    /** Wants new on the Discogs wantlist, and wants Discogs no longer lists. */
    wantsNew: number;
    wantsRemoved: number;
}

/**
 * The counts the user can act on from their last completed check: records new on Discogs, merged
 * ones, and wantlist changes (new wants, wants Discogs dropped). Date differences and "only in Musivault" are left out on purpose, since nobody is asked to do
 * anything about them. Counts are of the stored result, so they drop as soon as an apply has run.
 * Null when sync is off or needs reconnecting, or there is no completed check.
 */
export async function getPendingSummary(user: IUser): Promise<PendingSummary | null> {
    if (!user.discogs?.enabled || user.discogs.needsReconnect) return null;
    const report = await DiscogsSyncReport.findOne({ user: user._id, status: 'completed' })
        .select('finishedAt startedAt counts flags.kind wantlist.newCount wantlist.removedCount');
    if (!report) return null;
    return {
        finishedAt: report.finishedAt ?? report.startedAt,
        // A possible move relates a new release: count it once, as a flag.
        newOnDiscogs: report.counts.newOnDiscogs - (report.flags ?? []).filter(f => f.kind === 'possibleMove').length,
        merged: report.counts.merged,
        flagged: report.flags?.length ?? 0,
        wantsNew: report.wantlist?.newCount ?? 0,
        wantsRemoved: report.wantlist?.removedCount ?? 0
    };
}

/**
 * Take a release off the "updated on Discogs" list of the user's report, after its album was refreshed.
 * The album is shared by the user's items on that release, so all their rows go.
 */
export async function dropUpdatedRelease(userId: mongoose.Types.ObjectId, discogsId: number): Promise<void> {
    await DiscogsSyncReport.updateOne({ user: userId }, { $pull: { updated: { 'item.discogsId': discogsId } } });
}

/** The user's latest check, or null if they never ran one. */
export async function getReport(userId: mongoose.Types.ObjectId): Promise<IDiscogsSyncReport | null> {
    const report = await DiscogsSyncReport.findOne({ user: userId });
    // A job that was queued or running when the server restarted would otherwise show "running" forever.
    if (report && !hasActiveJob(userId)) {
        const interrupted = (status?: string) => status === 'queued' || status === 'running';
        if (interrupted(report.status)) {
            report.status = 'error';
            report.errorCode = 'failed';
            report.finishedAt = new Date();
        }
        if (report.apply && interrupted(report.apply.status)) {
            report.apply.status = 'error';
            report.apply.errorCode = 'failed';
            report.apply.finishedAt = new Date();
        }
        if (report.isModified()) await report.save();
    }
    return report;
}
