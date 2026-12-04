import mongoose from 'mongoose';
import WantItem from '../models/WantItem';
import User, { IUser } from '../models/User';
import { logger } from '../config/logger.config';
import { DiscogsWantEntry, DiscogsWantsPage } from '../types/discogs.types';
import { discogsRequest, stripArtistSuffixes, withRateLimitRetry } from '../utils/discogs.utils';
import { getReleaseDetails } from './discogs.service';
import { DiscogsCheckError, enqueueJob, flagRejectedToken, hasActiveJob, resolveToken } from './discogsSync.service';

const PAGE_SIZE = 100;

/**
 * Whether the user can copy their Discogs wantlist: `notConnected` (no account, or sync switched off),
 * `needsReconnect` (Discogs rejected the stored token), or `connected`. Read from the stored connection;
 * Discogs is not called.
 */
export type WantlistConnection = 'connected' | 'needsReconnect' | 'notConnected';

export function connectionOf(user: IUser): WantlistConnection {
    if (!user.discogs?.enabled) return 'notConnected';
    return user.discogs.needsReconnect ? 'needsReconnect' : 'connected';
}

/** What a refresh did. `total` is the size of the Discogs wantlist; nothing is ever removed. */
export interface WantlistRefreshResult {
    added: number;
    updated: number;
    total: number;
}

/** The want fields copied from a Discogs wantlist entry. Pure. */
export function wantFieldsOf(entry: DiscogsWantEntry) {
    const info = entry.basic_information;
    const format = info.formats?.[0];
    const label = info.labels?.[0];
    return {
        releaseId: entry.id,
        masterId: info.master_id || undefined,
        artist: stripArtistSuffixes((info.artists ?? []).map(a => a.name).join(', ')),
        title: info.title,
        year: info.year || undefined,
        thumb: info.thumb || undefined,
        cover: info.cover_image || undefined,
        format: format?.name,
        formatDescriptions: format?.descriptions ?? [],
        label: label?.name,
        catno: label?.catno && label.catno !== 'none' ? label.catno : undefined,
        genres: info.genres ?? [],
        styles: info.styles ?? [],
        dateAdded: new Date(entry.date_added)
    };
}

/**
 * Read the user's whole Discogs wantlist, one call per 100 wants, paced by `RATE_LIMIT_MS`.
 * @throws if the account was disconnected, no token is available, or Discogs fails (a 401 means the token was rejected)
 */
export async function fetchWantlist(userId: mongoose.Types.ObjectId): Promise<DiscogsWantEntry[]> {
    const user = await User.findById(userId).select('+discogs.tokenEncrypted');
    if (!user?.discogs) throw new Error('Discogs account was disconnected');
    const { username } = user.discogs;
    const token = resolveToken(user);

    const wants: DiscogsWantEntry[] = [];
    let page = 1;
    let pages = 1;
    do {
        const data = await withRateLimitRetry(
            () => discogsRequest<DiscogsWantsPage>(
                `/users/${encodeURIComponent(username)}/wants`,
                { sort: 'added', sort_order: 'asc', per_page: PAGE_SIZE, page },
                { token, applyRateLimit: page > 1 }
            ),
            { context: `wantlist page ${page}` }
        );
        pages = data.pagination.pages;
        wants.push(...data.wants);
        page++;
    } while (page <= pages);
    return wants;
}

/**
 * Copy the user's Discogs wantlist into Musivault: new wants are added and the details of known ones
 * refreshed. It never removes a want, so a record taken off the Discogs wantlist stays here until the user
 * removes it. A want kept only in Musivault that is also on Discogs becomes the Discogs one; the others
 * are left alone.
 * Runs through the shared Discogs queue, so it waits for a check or an apply that is running.
 * @throws DiscogsCheckError if no account is connected or it needs reconnecting, or the user already has a
 *   Discogs job running (`busy`)
 */
export async function refreshWantlist(userId: mongoose.Types.ObjectId): Promise<WantlistRefreshResult> {
    const user = await User.findById(userId);
    if (!user?.discogs?.enabled) {
        throw new DiscogsCheckError('notConnected', 'No Discogs account is connected.');
    }
    if (user.discogs.needsReconnect) {
        throw new DiscogsCheckError('needsReconnect', 'Discogs no longer accepts the stored token.');
    }
    if (hasActiveJob(userId)) {
        throw new DiscogsCheckError('busy', 'A Discogs check or apply is already running.');
    }

    let result: WantlistRefreshResult = { added: 0, updated: 0, total: 0 };
    await enqueueJob(userId, async () => {
        try {
            const entries = await fetchWantlist(userId);
            const known = new Set((await WantItem.find({ user: userId }).select('releaseId').lean()).map(w => w.releaseId));
            if (entries.length > 0) {
                await WantItem.bulkWrite(entries.map(entry => {
                    // A want added in Musivault that is now on Discogs becomes the Discogs one: its date and origin
                    // come from there too.
                    const { releaseId: _releaseId, ...fields } = { ...wantFieldsOf(entry), origin: 'discogs' as const };
                    // A key Discogs has no value for is unset rather than set to undefined (which would store
                    // null), so a want never keeps a stale cover or label.
                    const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
                    const unset = Object.fromEntries(Object.entries(fields).filter(([, value]) => value === undefined).map(([key]) => [key, '']));
                    return {
                        updateOne: {
                            filter: { user: userId, releaseId: entry.id },
                            update: {
                                $set: set,
                                ...(Object.keys(unset).length > 0 ? { $unset: unset } : {})
                            },
                            upsert: true
                        }
                    };
                }));
            }
            const ids = new Set(entries.map(e => e.id));
            const added = [...ids].filter(id => !known.has(id)).length;
            result = { added, updated: ids.size - added, total: ids.size };
            logger.info({ userId: String(userId), ...result }, '[Wantlist] Refreshed');
        } catch (error) {
            await flagRejectedToken(userId, error);
            throw error;
        }
    });
    return result;
}

/** The user's wants, newest on the wantlist first. */
export function listWants(userId: mongoose.Types.ObjectId) {
    return WantItem.find({ user: userId }).sort({ dateAdded: -1 }).lean();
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
