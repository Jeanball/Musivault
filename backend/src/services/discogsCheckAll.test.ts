import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';

const { reports, users, discogsRequest, storedItems, bulkWrite, albumBulkWrite, storedWants, wantBulkWrite, reportSets } = vi.hoisted(() => ({
    storedWants: [] as unknown[],
    wantBulkWrite: vi.fn(),
    reportSets: [] as Record<string, unknown>[],
    storedItems: [] as unknown[],
    bulkWrite: vi.fn(),
    albumBulkWrite: vi.fn(),
    reports: new Map<string, { status: string }>(),
    users: [] as { _id: unknown; discogs: { enabled: boolean; source: string; username: string; needsReconnect?: boolean } }[],
    discogsRequest: vi.fn()
}));

/** A mongoose-like query: awaitable, with `.select()` returning the same value. */
const query = <T>(value: T) => Object.assign(Promise.resolve(value), { select: () => Promise.resolve(value) });

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/User', () => ({
    default: {
        find: vi.fn(() => query(users)),
        findById: vi.fn((id: unknown) => query(users.find(u => String(u._id) === String(id)) ?? null)),
        updateOne: vi.fn(async () => undefined)
    }
}));
vi.mock('../models/DiscogsSyncReport', () => ({
    default: {
        findOne: vi.fn(async ({ user }: { user: unknown }) => reports.get(String(user)) ?? null),
        findOneAndUpdate: vi.fn(async ({ user }: { user: unknown }) => {
            const report = { status: 'queued' };
            reports.set(String(user), report);
            return report;
        }),
        updateOne: vi.fn(async ({ user }: { user: unknown }, update: { $set?: { status?: string } }) => {
            if (update.$set) reportSets.push(update.$set);
            const status = update.$set?.status;
            if (status) reports.set(String(user), { status });
        })
    }
}));
vi.mock('../models/CollectionItem', () => ({
    default: { find: () => ({ populate: () => ({ lean: async () => storedItems }) }), bulkWrite }
}));
vi.mock('../models/Album', () => ({ default: { bulkWrite: albumBulkWrite } }));
vi.mock('../models/WantItem', () => ({ default: { find: () => ({ select: () => ({ lean: async () => storedWants }) }), bulkWrite: wantBulkWrite } }));
vi.mock('../utils/discogs.utils', async importOriginal => ({
    ...(await importOriginal<typeof import('../utils/discogs.utils')>()),
    discogsRequest,
    delay: async () => undefined
}));

import User from '../models/User';
import { checkAllUsers, startCheck } from './discogsSync.service';
import { encryptSecret } from '../utils/crypto.utils';

const emptyPage = { pagination: { page: 1, pages: 1, items: 0 }, releases: [] };
const emptyWants = { pagination: { page: 1, pages: 1, items: 0 }, wants: [] };
/** The collection answers with `collection`; the wantlist with `wants`, whichever order the calls come in. */
const answer = (collection: unknown, wants: unknown = emptyWants) =>
    async (path: string) => (path.endsWith('/wants') ? wants : collection);
const addUser = (username: string, overrides: Partial<(typeof users)[number]['discogs']> = {}) => {
    const user = { _id: new mongoose.Types.ObjectId(), discogs: { enabled: true, source: 'server', username, ...overrides } };
    users.push(user);
    return user;
};
const rejected = (status: number) => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } });

describe('checkAllUsers', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.DISCOGS_PAT = 'server-token';
        reports.clear();
        users.length = 0;
        storedItems.length = 0;
        storedWants.length = 0;
        reportSets.length = 0;
        discogsRequest.mockReset();
        discogsRequest.mockImplementation(answer(emptyPage));
    });

    it('saves the clear Discogs links it finds, without waiting for an apply', async () => {
        const user = addUser('linked');
        const itemId = new mongoose.Types.ObjectId();
        storedItems.push({
            _id: itemId, addedAt: new Date('2020-01-01T00:00:00Z'), format: { name: 'Vinyl' },
            album: { discogsId: 1, title: 'T', artist: 'A', year: '1990' }
        });
        discogsRequest.mockImplementation(answer({
            pagination: { page: 1, pages: 1, items: 1 },
            releases: [{
                id: 1, instance_id: 11, date_added: '2020-01-01T00:00:00Z',
                basic_information: { id: 1, title: 'T', year: 1990, artists: [{ name: 'A' }], formats: [{ name: 'Vinyl' }] }
            }]
        }));

        await checkAllUsers();

        expect(bulkWrite).toHaveBeenCalledWith([{
            updateOne: {
                filter: { _id: itemId, user: user._id, discogsInstanceId: null },
                update: { $set: { discogsInstanceId: 11 } }
            }
        }]);
    });

    it('keeps the master id of the albums as Discogs has it, without asking', async () => {
        addUser('masters');
        const entry = (id: number, master_id?: number) => ({
            id, instance_id: id * 10, date_added: '2020-01-01T00:00:00Z',
            basic_information: { id, title: 'T', year: 1990, master_id, artists: [{ name: 'A' }], formats: [{ name: 'Vinyl' }] }
        });
        discogsRequest.mockImplementation(answer({
            pagination: { page: 1, pages: 1, items: 3 },
            releases: [entry(1, 73592), entry(2, 0), entry(3)]
        }));

        await checkAllUsers();

        // Release 3 says nothing about a master, so it is left as it is.
        expect(albumBulkWrite).toHaveBeenCalledWith([
            { updateOne: { filter: { discogsId: 1, masterId: { $ne: 73592 } }, update: { $set: { masterId: 73592 } } } },
            { updateOne: { filter: { discogsId: 2, masterId: { $exists: true } }, update: { $unset: { masterId: 1 } } } }
        ]);
    });

    describe('the wantlist', () => {
        const wantEntry = (id: number) => ({
            id, date_added: '2024-03-01T10:00:00Z',
            basic_information: { id, title: `Want ${id}`, year: 1995, artists: [{ name: 'Death' }], formats: [{ name: 'Vinyl' }] }
        });
        const stored = (releaseId: number, origin: 'discogs' | 'musivault') =>
            ({ releaseId, artist: 'Death', title: `Want ${releaseId}`, year: 1995, format: 'Vinyl', dateAdded: new Date('2024-01-01'), origin });
        const savedWantlist = () => reportSets.map(set => set.wantlist as Record<string, unknown> | undefined).find(Boolean);

        it('reports wants new on Discogs and wants it no longer lists, without changing the new or removed ones', async () => {
            addUser('wanter');
            storedWants.push(stored(1, 'discogs'), stored(2, 'discogs'), stored(3, 'musivault'));
            discogsRequest.mockImplementation(answer(emptyPage, { pagination: { page: 1, pages: 1, items: 2 }, wants: [wantEntry(1), wantEntry(5)] }));

            await checkAllUsers();

            expect(savedWantlist()).toMatchObject({
                status: 'completed', total: 2, newCount: 1, removedCount: 1, localOnly: 1,
                newOnDiscogs: [expect.objectContaining({ releaseId: 5, title: 'Want 5' })],
                noLongerOnDiscogs: [expect.objectContaining({ releaseId: 2 })]
            });
            // Only the want that is on both sides is written (refreshed); 5 is added only by an apply.
            expect(wantBulkWrite.mock.calls[0][0].map((op: { updateOne: { filter: { releaseId: number } } }) => op.updateOne.filter.releaseId)).toEqual([1]);
        });

        it('keeps the collection result when the wantlist cannot be read, and says so', async () => {
            addUser('wanter');
            discogsRequest.mockImplementation(async (path: string) => {
                if (path.endsWith('/wants')) throw rejected(500);
                return emptyPage;
            });

            expect(await checkAllUsers()).toEqual({ checked: 1, failed: 0, skipped: 0 });
            expect(savedWantlist()).toMatchObject({ status: 'failed', newCount: 0, removedCount: 0 });
            expect(reportSets.some(set => set.status === 'completed')).toBe(true);
        });

        it('fails the check when Discogs rejects the token on the wantlist', async () => {
            const user = addUser('revoked');
            discogsRequest.mockImplementation(async (path: string) => {
                if (path.endsWith('/wants')) throw rejected(401);
                return emptyPage;
            });

            expect(await checkAllUsers()).toEqual({ checked: 0, failed: 1, skipped: 0 });
            expect(User.updateOne).toHaveBeenCalledWith({ _id: user._id }, { $set: { 'discogs.needsReconnect': true } });
        });
    });

    it('does nothing when no one has sync on', async () => {
        expect(await checkAllUsers()).toEqual({ checked: 0, failed: 0, skipped: 0 });
        expect(discogsRequest).not.toHaveBeenCalled();
    });

    it('only asks for users with sync on whose token still works', async () => {
        await checkAllUsers();

        expect(User.find).toHaveBeenCalledWith({ 'discogs.enabled': true, 'discogs.needsReconnect': { $ne: true } });
    });

    it('checks every user, one after another, and tells which one is next', async () => {
        addUser('first');
        addUser('second');
        const seen: [number, number, string][] = [];

        const result = await checkAllUsers((current, total, username) => seen.push([current, total, username]));

        expect(result).toEqual({ checked: 2, failed: 0, skipped: 0 });
        expect(seen).toEqual([[1, 2, 'first'], [2, 2, 'second']]);
        expect(discogsRequest.mock.calls.map(c => c[0])).toEqual([
            '/users/first/collection/folders/0/releases',
            '/users/first/wants',
            '/users/second/collection/folders/0/releases',
            '/users/second/wants'
        ]);
    });

    it('goes on with the others when one check fails', async () => {
        addUser('first');
        addUser('broken');
        addUser('third');
        discogsRequest.mockImplementation(async (path: string) => {
            if (path === '/users/broken/collection/folders/0/releases') throw rejected(500);
            return answer(emptyPage)(path);
        });

        expect(await checkAllUsers()).toEqual({ checked: 2, failed: 1, skipped: 0 });
    });

    it('marks a user whose token Discogs rejected as needing a reconnect', async () => {
        const user = addUser('revoked');
        discogsRequest.mockRejectedValueOnce(rejected(401));

        expect(await checkAllUsers()).toEqual({ checked: 0, failed: 1, skipped: 0 });
        expect(User.updateOne).toHaveBeenCalledWith({ _id: user._id }, { $set: { 'discogs.needsReconnect': true } });
    });

    it('marks a user whose stored token can no longer be decrypted as needing a reconnect', async () => {
        // A lost or replaced ENCRYPTION_KEY: the token was stored under the old key.
        vi.stubEnv('ENCRYPTION_KEY', 'the-old-key');
        const tokenEncrypted = encryptSecret('their-token');
        vi.stubEnv('ENCRYPTION_KEY', 'the-new-key');
        const user = addUser('locked-out', { source: 'own', tokenEncrypted } as never);

        expect(await checkAllUsers()).toEqual({ checked: 0, failed: 1, skipped: 0 });
        expect(User.updateOne).toHaveBeenCalledWith({ _id: user._id }, { $set: { 'discogs.needsReconnect': true } });
        expect(discogsRequest).not.toHaveBeenCalled();
        vi.unstubAllEnvs();
    });

    it('does not mark a user as needing a reconnect when Discogs is just unreachable', async () => {
        addUser('offline');
        discogsRequest.mockRejectedValueOnce(Object.assign(new Error('ECONNRESET'), { isAxiosError: true }));

        expect(await checkAllUsers()).toEqual({ checked: 0, failed: 1, skipped: 0 });
        expect(User.updateOne).not.toHaveBeenCalled();
    });

    it('leaves out a user whose own check is already running', async () => {
        const busy = addUser('busy');
        addUser('idle');
        const running = startCheck(busy._id as mongoose.Types.ObjectId);
        await running;

        const result = await checkAllUsers();

        expect(result.skipped).toBe(1);
        expect(result.checked).toBe(1);
    });
});
