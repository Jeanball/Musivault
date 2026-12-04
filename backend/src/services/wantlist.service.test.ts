import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';

const { users, known, bulkWrite, discogsRequest, userUpdateOne } = vi.hoisted(() => ({
    users: [] as { _id: unknown; discogs: { enabled: boolean; source: string; username: string; needsReconnect?: boolean } }[],
    known: [] as { releaseId: number }[],
    bulkWrite: vi.fn(),
    discogsRequest: vi.fn(),
    userUpdateOne: vi.fn(async () => undefined)
}));

/** A mongoose-like query: awaitable, with `.select()` and `.lean()` returning the same value. */
const query = <T>(value: T) => {
    const q: Promise<T> & { select?: () => unknown; lean?: () => unknown } = Promise.resolve(value);
    q.select = () => q;
    q.lean = () => q;
    return q;
};

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/User', () => ({
    default: {
        findById: vi.fn((id: unknown) => query(users.find(u => String(u._id) === String(id)) ?? null)),
        updateOne: userUpdateOne
    }
}));
vi.mock('../models/WantItem', () => ({ default: { find: vi.fn(() => query(known)), bulkWrite } }));
vi.mock('../models/CollectionItem', () => ({ default: {} }));
vi.mock('../models/DiscogsSyncReport', () => ({ default: {} }));
vi.mock('../utils/discogs.utils', async importOriginal => ({
    ...(await importOriginal<typeof import('../utils/discogs.utils')>()),
    discogsRequest,
    delay: async () => undefined
}));

import { DiscogsCheckError, enqueueJob } from './discogsSync.service';
import { connectionOf, refreshWantlist, wantFieldsOf } from './wantlist.service';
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

    it('never removes a want that is no longer on Discogs, and never overwrites the date it was added', async () => {
        const user = addUser();
        known.push({ releaseId: 99 });
        discogsRequest.mockResolvedValueOnce(page([entry(1)]));

        await refreshWantlist(user._id as mongoose.Types.ObjectId);

        const operations: { updateOne?: { update: Record<string, Record<string, unknown>> }; deleteOne?: unknown; deleteMany?: unknown }[] = bulkWrite.mock.calls[0][0];
        expect(operations.some(op => op.deleteOne || op.deleteMany)).toBe(false);
        expect(operations[0].updateOne?.update.$set).not.toHaveProperty('dateAdded');
        expect(operations[0].updateOne?.update.$setOnInsert).toHaveProperty('dateAdded');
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
