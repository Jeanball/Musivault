import mongoose from 'mongoose';
import WantItem, { IWantItem } from '../models/WantItem';
import type { IDiscogsReportWant } from '../models/DiscogsSyncReport';
import { DiscogsWantEntry, DiscogsWantsPage } from '../types/discogs.types';
import { discogsRequest, stripArtistSuffixes, withRateLimitRetry } from '../utils/discogs.utils';

const PAGE_SIZE = 100;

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
 * Read a whole Discogs wantlist, one call per 100 wants, each paced by `RATE_LIMIT_MS` (the caller has
 * usually just read the collection, so the first call waits too).
 * @throws what Discogs throws; a 401 means the token was rejected
 */
export async function fetchWantlist(username: string, token: string): Promise<DiscogsWantEntry[]> {
    const wants: DiscogsWantEntry[] = [];
    let page = 1;
    let pages = 1;
    do {
        const data = await withRateLimitRetry(
            () => discogsRequest<DiscogsWantsPage>(
                `/users/${encodeURIComponent(username)}/wants`,
                { sort: 'added', sort_order: 'asc', per_page: PAGE_SIZE, page },
                { token, applyRateLimit: true }
            ),
            { context: `wantlist page ${page}` }
        );
        pages = data.pagination.pages;
        wants.push(...data.wants);
        page++;
    } while (page <= pages);
    return wants;
}

/** A want as the comparison reads it. */
export type ComparableWant = Pick<IWantItem, 'releaseId' | 'artist' | 'title' | 'year' | 'thumb' | 'format' | 'dateAdded' | 'origin'>;

/** The user's wants, as the comparison reads them. */
export async function loadWants(userId: mongoose.Types.ObjectId): Promise<ComparableWant[]> {
    return WantItem.find({ user: userId })
        .select('releaseId artist title year thumb format dateAdded origin')
        .lean<ComparableWant[]>();
}

/** What the check found between a Discogs wantlist and the user's wants. */
export interface WantlistComparison {
    /** Wants on Discogs, counted once per release. */
    total: number;
    /** Entries on Discogs with no want here yet. */
    newOnDiscogs: DiscogsWantEntry[];
    /** Entries on Discogs the user already has a want for, to be refreshed and, for a local want, linked. */
    known: DiscogsWantEntry[];
    /** Copied wants whose release is no longer on the Discogs wantlist. */
    noLongerOnDiscogs: IDiscogsReportWant[];
    /** Wants kept only in Musivault that are not on Discogs. For information only. */
    localOnly: number;
}

/** A want or a Discogs entry as a report row. */
export const wantReportRow = (want: Pick<ComparableWant, 'releaseId' | 'artist' | 'title' | 'year' | 'thumb' | 'format' | 'dateAdded'>): IDiscogsReportWant => ({
    releaseId: want.releaseId,
    artist: want.artist,
    title: want.title,
    year: want.year || undefined,
    thumb: want.thumb || undefined,
    format: want.format || undefined,
    dateAdded: want.dateAdded
});

/**
 * Compare a Discogs wantlist with the user's wants, by release id. Pure: no I/O, and neither argument is changed.
 * - `newOnDiscogs`: on Discogs, no want here.
 * - `noLongerOnDiscogs`: a want copied from Discogs (`origin: 'discogs'`) that Discogs no longer lists.
 * - `localOnly`: wants kept only in Musivault and not on Discogs. Never reported for removal: Discogs never had them.
 */
export function compareWantlist(entries: readonly DiscogsWantEntry[], wants: readonly ComparableWant[]): WantlistComparison {
    const byRelease = new Map(entries.map(entry => [entry.id, entry]));
    const have = new Set(wants.map(want => want.releaseId));
    const unique = [...byRelease.values()];
    return {
        total: unique.length,
        newOnDiscogs: unique.filter(entry => !have.has(entry.id)),
        known: unique.filter(entry => have.has(entry.id)),
        noLongerOnDiscogs: wants.filter(want => want.origin === 'discogs' && !byRelease.has(want.releaseId)).map(wantReportRow),
        localOnly: wants.filter(want => want.origin === 'musivault' && !byRelease.has(want.releaseId)).length
    };
}

/** The `updateOne` that makes a want the copy of a Discogs entry (upserting it). Keys Discogs has no value for are unset, so a want never keeps a stale cover or label. */
function copyEntry(userId: mongoose.Types.ObjectId, entry: DiscogsWantEntry) {
    const { releaseId: _releaseId, ...fields } = { ...wantFieldsOf(entry), origin: 'discogs' as const };
    const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    const unset = Object.fromEntries(Object.entries(fields).filter(([, value]) => value === undefined).map(([key]) => [key, '']));
    return {
        updateOne: {
            filter: { user: userId, releaseId: entry.id },
            update: { $set: set, ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}) },
            upsert: true
        }
    };
}

/**
 * Bring the wants the user already has up to date with the Discogs entries (`known`): their details are
 * refreshed, and a want kept only in Musivault that is on Discogs becomes the Discogs one, taking its date
 * (no duplicate is made). Changes nothing the user can have edited, so a check does it without asking, like
 * saving the hidden link between a record and its Discogs entry.
 */
export async function syncKnownWants(userId: mongoose.Types.ObjectId, known: readonly DiscogsWantEntry[]): Promise<void> {
    if (known.length === 0) return;
    await WantItem.bulkWrite(known.map(entry => copyEntry(userId, entry)));
}

/** What an apply does with the wantlist rows the user ticked. */
export interface WantlistApplyPlan {
    /** Ticked new wants that are still new, as the entries to copy. */
    adds: DiscogsWantEntry[];
    /** Ticked removals that still hold. */
    removes: IDiscogsReportWant[];
    /** Ticked rows that no longer hold (added or removed meanwhile) and so are left alone. */
    skipped: number;
}

/**
 * Work out what an apply does with the ticked wantlist rows, against a fresh comparison (`null` when the
 * wantlist could not be read: everything ticked is skipped). A row that no longer holds is skipped, never guessed at. Pure.
 */
export function planWantlistApply(
    comparison: WantlistComparison | null,
    selection: { add: readonly number[]; remove: readonly number[] }
): WantlistApplyPlan {
    const newById = new Map((comparison?.newOnDiscogs ?? []).map(entry => [entry.id, entry]));
    const goneById = new Map((comparison?.noLongerOnDiscogs ?? []).map(want => [want.releaseId, want]));
    const adds = selection.add.flatMap(id => newById.get(id) ?? []);
    const removes = selection.remove.flatMap(id => goneById.get(id) ?? []);
    return { adds, removes, skipped: selection.add.length + selection.remove.length - adds.length - removes.length };
}

/**
 * Carry out a plan: copy the new wants (no call to Discogs: the wantlist entries carry the release data) and
 * delete the removed ones. Only a want copied from Discogs is deleted, so a want kept in Musivault is never lost.
 * @returns how many wants were added and removed
 */
export async function applyWantlistPlan(userId: mongoose.Types.ObjectId, plan: WantlistApplyPlan): Promise<{ added: number; removed: number }> {
    if (plan.adds.length > 0) {
        await WantItem.bulkWrite(plan.adds.map(entry => copyEntry(userId, entry)));
    }
    let removed = 0;
    if (plan.removes.length > 0) {
        const result = await WantItem.deleteMany({ user: userId, origin: 'discogs', releaseId: { $in: plan.removes.map(w => w.releaseId) } });
        removed = result.deletedCount ?? 0;
    }
    return { added: plan.adds.length, removed };
}
