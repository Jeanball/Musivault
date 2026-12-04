import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';

const { ownedItems, users, known, bulkWrite, discogsRequest, userUpdateOne, wantFindOne, wantCreate, wantDeleteOne, getReleaseDetails } = vi.hoisted(() => ({
    ownedItems: [] as unknown[],
    wantFindOne: vi.fn(),
    wantCreate: vi.fn(),
    wantDeleteOne: vi.fn(),
    getReleaseDetails: vi.fn(),
    users: [] as { _id: unknown; discogs: { enabled: boolean; source: string; username: string; needsReconnect?: boolean } }[],
    known: [] as { releaseId: number }[],
    bulkWrite: vi.fn(),
    discogsRequest: vi.fn(),
    userUpdateOne: vi.fn(async () => undefined)
}));

/** A mongoose-like query: awaitable, with `.select()` and `.lean()` returning the same value. */
const query = <T>(value: T) => {
    const q: Promise<T> & Record<string, () => unknown> = Promise.resolve(value) as never;
    q.select = () => q;
    q.lean = () => q;
    q.sort = () => q;
    q.populate = () => q;
    return q;
};

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/User', () => ({
    default: {
        findById: vi.fn((id: unknown) => query(users.find(u => String(u._id) === String(id)) ?? null)),
        updateOne: userUpdateOne
    }
}));
vi.mock('../models/WantItem', () => ({
    default: { find: vi.fn(() => query(known)), findOne: (...args: unknown[]) => query(wantFindOne(...args)), create: wantCreate, deleteOne: wantDeleteOne, bulkWrite }
}));
vi.mock('./discogs.service', () => ({ getReleaseDetails }));
vi.mock('../models/CollectionItem', () => ({ default: { find: vi.fn(() => query(ownedItems)) } }));
vi.mock('../models/DiscogsSyncReport', () => ({ default: {} }));
vi.mock('../utils/discogs.utils', async importOriginal => ({
    ...(await importOriginal<typeof import('../utils/discogs.utils')>()),
    discogsRequest,
    delay: async () => undefined
}));

import { DiscogsCheckError, enqueueJob } from './discogsSync.service';
import { addWant, connectionOf, getWantStatus, listWants, refreshWantlist, removeWant, wantFieldsOf, withOwnership, type OwnedItem } from './wantlist.service';
import type { IUser } from '../models/User';

const entry = (id: number, overrides: Record<string, unknown> = {}) => ({
    id,
    date_added: '2024-03-01T10:00:00-08:00',
    basic_information: {
        id,
        master_id: 15896,
        title: 'Symbolic',
        year: 1995,
        thumb: 'thumb.jpg',
        cover_image: 'cover.jpg',
        artists: [{ name: 'Death (2)' }],
        labels: [{ name: 'Roadrunner Records', catno: 'RR 8970-2' }],
        formats: [{ name: 'Vinyl', descriptions: ['LP', 'Album'] }],
        genres: ['Rock'],
        styles: ['Death Metal'],
        ...overrides
    }
});
const page = (wants: unknown[], pages = 1) => ({ pagination: { page: 1, pages, items: wants.length }, wants });
const addUser = (overrides: Partial<(typeof users)[number]['discogs']> = {}) => {
    const user = { _id: new mongoose.Types.ObjectId(), discogs: { enabled: true, source: 'server', username: 'alex', ...overrides } };
    users.push(user);
    return user;
};
const rejected = (status: number) => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } });

describe('wantFieldsOf', () => {
    it('copies the release data and drops the Discogs "(n)" suffix from artist names', () => {
        expect(wantFieldsOf(entry(1396918))).toMatchObject({
            releaseId: 1396918, masterId: 15896, artist: 'Death', title: 'Symbolic', year: 1995,
            format: 'Vinyl', formatDescriptions: ['LP', 'Album'], label: 'Roadrunner Records', catno: 'RR 8970-2',
            genres: ['Rock'], styles: ['Death Metal'], dateAdded: new Date('2024-03-01T10:00:00-08:00')
        });
    });

    it('leaves out what Discogs reports as missing: no master (0), unknown year (0), catalogue number "none"', () => {
        const fields = wantFieldsOf(entry(2, { master_id: 0, year: 0, labels: [{ name: 'Self-released', catno: 'none' }] }));

        expect(fields.masterId).toBeUndefined();
        expect(fields.year).toBeUndefined();
        expect(fields.catno).toBeUndefined();
    });

    it('joins several artists', () => {
        expect(wantFieldsOf(entry(3, { artists: [{ name: 'Shelter (2)' }, { name: 'Boysetsfire' }] })).artist).toBe('Shelter, Boysetsfire');
    });
});

describe('refreshWantlist', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.DISCOGS_PAT = 'server-token';
        users.length = 0;
        known.length = 0;
    });

    it('adds new wants and refreshes known ones, counting both', async () => {
        const user = addUser();
        known.push({ releaseId: 1 });
        discogsRequest.mockResolvedValueOnce(page([entry(1), entry(2), entry(3)]));

        const result = await refreshWantlist(user._id as mongoose.Types.ObjectId);

        expect(result).toEqual({ added: 2, updated: 1, total: 3 });
        expect(bulkWrite).toHaveBeenCalledOnce();
        const operations = bulkWrite.mock.calls[0][0];
        expect(operations).toHaveLength(3);
        expect(operations[0].updateOne).toMatchObject({ filter: { releaseId: 1 }, upsert: true });
    });

    it('reads every page', async () => {
        const user = addUser();
        discogsRequest
            .mockResolvedValueOnce(page([entry(1)], 2))
            .mockResolvedValueOnce(page([entry(2)], 2));

        const result = await refreshWantlist(user._id as mongoose.Types.ObjectId);

        expect(discogsRequest).toHaveBeenCalledTimes(2);
        expect(discogsRequest.mock.calls[1][1]).toMatchObject({ page: 2 });
        expect(result.total).toBe(2);
    });

    it('never removes a want that is no longer on Discogs', async () => {
        const user = addUser();
        known.push({ releaseId: 99 });
        discogsRequest.mockResolvedValueOnce(page([entry(1)]));

        await refreshWantlist(user._id as mongoose.Types.ObjectId);

        const operations: { deleteOne?: unknown; deleteMany?: unknown }[] = bulkWrite.mock.calls[0][0];
        expect(operations.some(op => op.deleteOne || op.deleteMany)).toBe(false);
    });

    it('makes a want kept only in Musivault the Discogs one when it shows up on Discogs, taking its date', async () => {
        const user = addUser();
        discogsRequest.mockResolvedValueOnce(page([entry(1)]));

        await refreshWantlist(user._id as mongoose.Types.ObjectId);

        const { update } = bulkWrite.mock.calls[0][0][0].updateOne;
        expect(update.$set).toMatchObject({ origin: 'discogs', dateAdded: new Date('2024-03-01T10:00:00-08:00') });
    });

    it('unsets a field that Discogs no longer has instead of storing null', async () => {
        const user = addUser();
        discogsRequest.mockResolvedValueOnce(page([entry(1, { cover_image: undefined })]));

        await refreshWantlist(user._id as mongoose.Types.ObjectId);

        const { update } = bulkWrite.mock.calls[0][0][0].updateOne;
        expect(update.$set).not.toHaveProperty('cover');
        expect(update.$unset).toHaveProperty('cover');
    });

    it('handles an empty wantlist without writing', async () => {
        const user = addUser();
        discogsRequest.mockResolvedValueOnce(page([]));

        expect(await refreshWantlist(user._id as mongoose.Types.ObjectId)).toEqual({ added: 0, updated: 0, total: 0 });
        expect(bulkWrite).not.toHaveBeenCalled();
    });

    it('refuses when no account is connected, without calling Discogs', async () => {
        const user = addUser({ enabled: false });

        await expect(refreshWantlist(user._id as mongoose.Types.ObjectId)).rejects.toMatchObject({ code: 'notConnected' });
        expect(discogsRequest).not.toHaveBeenCalled();
    });

    it('refuses when the token needs reconnecting', async () => {
        const user = addUser({ needsReconnect: true });

        await expect(refreshWantlist(user._id as mongoose.Types.ObjectId)).rejects.toMatchObject({ code: 'needsReconnect' });
    });

    it('refuses while the user has another Discogs job running', async () => {
        const user = addUser();
        let release!: () => void;
        const running = enqueueJob(user._id as mongoose.Types.ObjectId, () => new Promise<void>(resolve => { release = resolve; }));

        await expect(refreshWantlist(user._id as mongoose.Types.ObjectId)).rejects.toBeInstanceOf(DiscogsCheckError);
        await expect(refreshWantlist(user._id as mongoose.Types.ObjectId)).rejects.toMatchObject({ code: 'busy' });

        release();
        await running;
    });

    it('marks the connection as needing a reconnect when Discogs rejects the token', async () => {
        const user = addUser();
        discogsRequest.mockRejectedValueOnce(rejected(401));

        await expect(refreshWantlist(user._id as mongoose.Types.ObjectId)).rejects.toBeTruthy();

        expect(userUpdateOne).toHaveBeenCalledWith({ _id: user._id }, { $set: { 'discogs.needsReconnect': true } });
        expect(bulkWrite).not.toHaveBeenCalled();
    });
});

describe('connectionOf', () => {
    const userWith = (discogs?: { enabled: boolean; needsReconnect?: boolean }) => ({ discogs }) as unknown as IUser;

    it('is notConnected without an account, and when sync is switched off', () => {
        expect(connectionOf(userWith(undefined))).toBe('notConnected');
        expect(connectionOf(userWith({ enabled: false }))).toBe('notConnected');
    });

    it('is needsReconnect when Discogs rejected the token', () => {
        expect(connectionOf(userWith({ enabled: true, needsReconnect: true }))).toBe('needsReconnect');
    });

    it('is connected otherwise', () => {
        expect(connectionOf(userWith({ enabled: true, needsReconnect: false }))).toBe('connected');
    });
});

describe('addWant', () => {
    const userId = new mongoose.Types.ObjectId();
    const release = {
        discogsId: 1396918, master_id: 15896, title: 'Symbolic', artist: 'Death (2)', year: '1995', cover_image: 'cover.jpg',
        genres: ['Rock'], styles: ['Death Metal'], tracklist: [],
        availableFormats: [{ name: 'Vinyl', descriptions: ['LP', 'Album'], text: '' }],
        labels: [{ name: 'Roadrunner Records', catno: 'RR 8957-1' }]
    };

    beforeEach(() => {
        vi.clearAllMocks();
        wantFindOne.mockReset();
        wantCreate.mockReset();
    });

    it('stores the release as a want kept only in Musivault, with the release data from Discogs', async () => {
        wantFindOne.mockReturnValue(null);
        getReleaseDetails.mockResolvedValue(release);
        wantCreate.mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

        const result = await addWant(userId, 1396918);

        expect(result.created).toBe(true);
        expect(result.want.origin).toBe('musivault');
        expect(getReleaseDetails).toHaveBeenCalledWith('1396918');
        expect(wantCreate).toHaveBeenCalledWith(expect.objectContaining({
            user: userId, releaseId: 1396918, masterId: 15896, artist: 'Death', title: 'Symbolic', year: 1995,
            format: 'Vinyl', formatDescriptions: ['LP', 'Album'], label: 'Roadrunner Records', catno: 'RR 8957-1', origin: 'musivault'
        }));
    });

    it('does nothing, and does not call Discogs, when the release is already wanted', async () => {
        const id = new mongoose.Types.ObjectId();
        wantFindOne.mockReturnValue({ _id: id, origin: 'discogs' });

        const result = await addWant(userId, 1396918);

        expect(result).toEqual({ want: { _id: id, origin: 'discogs' }, created: false });
        expect(getReleaseDetails).not.toHaveBeenCalled();
        expect(wantCreate).not.toHaveBeenCalled();
    });

    it('treats a duplicate-key error from a simultaneous request as already added', async () => {
        const id = new mongoose.Types.ObjectId();
        wantFindOne.mockReturnValueOnce(null).mockReturnValueOnce({ _id: id, origin: 'musivault' });
        getReleaseDetails.mockResolvedValue(release);
        wantCreate.mockRejectedValue(Object.assign(new Error('E11000'), { code: 11000 }));

        expect(await addWant(userId, 1396918)).toEqual({ want: { _id: id, origin: 'musivault' }, created: false });
    });

    it('lets a Discogs failure through (no want is stored)', async () => {
        wantFindOne.mockReturnValue(null);
        getReleaseDetails.mockRejectedValue(rejected(404));

        await expect(addWant(userId, 1)).rejects.toBeTruthy();
        expect(wantCreate).not.toHaveBeenCalled();
    });
});

describe('removeWant and getWantStatus', () => {
    const userId = new mongoose.Types.ObjectId();
    const wantId = new mongoose.Types.ObjectId();

    beforeEach(() => {
        wantFindOne.mockReset();
        wantDeleteOne.mockReset();
    });

    it('removes a want kept only in Musivault, scoped to the user', async () => {
        wantFindOne.mockReturnValue({ _id: wantId, origin: 'musivault' });

        expect(await removeWant(userId, String(wantId))).toBe('removed');
        expect(wantFindOne).toHaveBeenCalledWith({ _id: String(wantId), user: userId });
        expect(wantDeleteOne).toHaveBeenCalledWith({ _id: String(wantId), user: userId });
    });

    it('refuses one copied from Discogs, which the next update would bring back', async () => {
        wantFindOne.mockReturnValue({ _id: wantId, origin: 'discogs' });

        expect(await removeWant(userId, String(wantId))).toBe('fromDiscogs');
        expect(wantDeleteOne).not.toHaveBeenCalled();
    });

    it("does not find another user's want, or a malformed id", async () => {
        wantFindOne.mockReturnValue(null);

        expect(await removeWant(userId, String(wantId))).toBe('notFound');
        expect(await removeWant(userId, 'not-an-id')).toBe('notFound');
        expect(wantDeleteOne).not.toHaveBeenCalled();
    });

    it('reports where a want comes from, or null', async () => {
        wantFindOne.mockReturnValueOnce({ _id: wantId, origin: 'musivault' }).mockReturnValueOnce(null);

        expect(await getWantStatus(userId, 5)).toEqual({ _id: wantId, origin: 'musivault' });
        expect(await getWantStatus(userId, 6)).toBeNull();
        expect(wantFindOne).toHaveBeenCalledWith({ user: userId, releaseId: 5 });
    });
});

describe('withOwnership', () => {
    const want = (releaseId: number, artist = 'Death', title = 'Symbolic') => ({ releaseId, artist, title });
    const item = (over: Partial<OwnedItem>): OwnedItem => ({ itemId: 'i1', artist: 'Death', title: 'Symbolic', ...over });

    it('marks a want whose exact release is in the collection, with the condition of each copy', () => {
        const [result] = withOwnership([want(100)], [
            item({ itemId: 'a', discogsId: 100, mediaCondition: 'VG+', sleeveCondition: 'VG' }),
            item({ itemId: 'b', discogsId: 100, mediaCondition: 'NM' })
        ]);

        expect(result.owned).toEqual({ itemId: 'a', copies: [{ mediaCondition: 'VG+', sleeveCondition: 'VG' }, { mediaCondition: 'NM', sleeveCondition: undefined }] });
        expect(result.otherPressings).toBeUndefined();
    });

    it('counts other pressings of the same album when the exact release is not owned', () => {
        const [result] = withOwnership([want(100)], [item({ discogsId: 200 }), item({ itemId: 'b', discogsId: 300 })]);

        expect(result.owned).toBeUndefined();
        expect(result.otherPressings).toBe(2);
    });

    it('matches the album ignoring case, punctuation and the Discogs "(n)" suffix', () => {
        const [result] = withOwnership([want(100, 'Death (2)', 'Symbolic')], [item({ discogsId: 200, artist: 'DEATH', title: 'symbolic!' })]);

        expect(result.otherPressings).toBe(1);
    });

    it('does not relate unrelated records, or a want with nothing owned', () => {
        const [a, b] = withOwnership([want(100), want(101, 'Obituary', 'Cause Of Death')], [item({ discogsId: 200, artist: 'Death', title: 'Human' })]);

        expect(a.owned).toBeUndefined();
        expect(a.otherPressings).toBeUndefined();
        expect(b).toEqual(want(101, 'Obituary', 'Cause Of Death'));
    });

    it('finds a manually added album (no Discogs id) as another pressing, never as the exact release', () => {
        const [result] = withOwnership([want(100)], [item({ discogsId: undefined })]);

        expect(result.owned).toBeUndefined();
        expect(result.otherPressings).toBe(1);
    });

    it('does not change its input', () => {
        const wants = [want(100)];
        withOwnership(wants, [item({ discogsId: 100 })]);

        expect(wants).toEqual([want(100)]);
    });
});

describe('listWants', () => {
    it('reads the wants and the collection and relates them', async () => {
        known.length = 0;
        known.push({ releaseId: 100, artist: 'Death', title: 'Symbolic' } as never);
        ownedItems.length = 0;
        ownedItems.push({ _id: 'item-1', album: { discogsId: 100, artist: 'Death', title: 'Symbolic' }, mediaCondition: 'VG+' });

        const [want] = await listWants(new mongoose.Types.ObjectId());

        expect(want.owned).toEqual({ itemId: 'item-1', copies: [{ mediaCondition: 'VG+', sleeveCondition: undefined }] });
    });

    it('leaves out collection items whose album is gone', async () => {
        known.length = 0;
        known.push({ releaseId: 100, artist: 'Death', title: 'Symbolic' } as never);
        ownedItems.length = 0;
        ownedItems.push({ _id: 'item-2', album: null });

        const [want] = await listWants(new mongoose.Types.ObjectId());

        expect(want.owned).toBeUndefined();
    });
});
