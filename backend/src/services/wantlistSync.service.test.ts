import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';

const { stored, bulkWrite, deleteMany, discogsRequest } = vi.hoisted(() => ({
    stored: [] as unknown[],
    bulkWrite: vi.fn(),
    deleteMany: vi.fn(async () => ({ deletedCount: 0 })),
    discogsRequest: vi.fn()
}));

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/WantItem', () => ({
    default: { find: vi.fn(() => ({ select: () => ({ lean: async () => stored }) })), bulkWrite, deleteMany }
}));
vi.mock('../utils/discogs.utils', async importOriginal => ({
    ...(await importOriginal<typeof import('../utils/discogs.utils')>()),
    discogsRequest,
    delay: async () => undefined
}));

import {
    applyWantlistPlan, compareWantlist, fetchWantlist, planWantlistApply, syncKnownWants, wantFieldsOf, type ComparableWant
} from './wantlistSync.service';
import type { DiscogsWantEntry } from '../types/discogs.types';

const entry = (id: number, overrides: Record<string, unknown> = {}): DiscogsWantEntry => ({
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
const want = (releaseId: number, origin: 'discogs' | 'musivault' = 'discogs'): ComparableWant => ({
    releaseId, artist: 'Death', title: 'Symbolic', year: 1995, thumb: 't.jpg', format: 'Vinyl', dateAdded: new Date('2024-01-01T00:00:00Z'), origin
});
const page = (wants: unknown[], pages = 1) => ({ pagination: { page: 1, pages, items: wants.length }, wants });
const userId = new mongoose.Types.ObjectId();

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

describe('fetchWantlist', () => {
    beforeEach(() => discogsRequest.mockReset());

    it('reads every page, paced, with the given token', async () => {
        discogsRequest.mockResolvedValueOnce(page([entry(1)], 2)).mockResolvedValueOnce(page([entry(2)], 2));

        const wants = await fetchWantlist('alex', 'token');

        expect(wants.map(w => w.id)).toEqual([1, 2]);
        expect(discogsRequest.mock.calls.map(c => [c[0], c[1].page, c[2]])).toEqual([
            ['/users/alex/wants', 1, { token: 'token', applyRateLimit: true }],
            ['/users/alex/wants', 2, { token: 'token', applyRateLimit: true }]
        ]);
    });

    it('lets a Discogs failure through', async () => {
        discogsRequest.mockRejectedValueOnce(new Error('boom'));

        await expect(fetchWantlist('alex', 'token')).rejects.toThrow('boom');
    });
});

describe('compareWantlist', () => {
    it('finds the entries with no want yet, and the ones that are known', () => {
        const result = compareWantlist([entry(1), entry(2), entry(3)], [want(1)]);

        expect(result.newOnDiscogs.map(e => e.id)).toEqual([2, 3]);
        expect(result.known.map(e => e.id)).toEqual([1]);
        expect(result.total).toBe(3);
    });

    it('reports a copied want that Discogs no longer lists', () => {
        const result = compareWantlist([entry(1)], [want(1), want(2)]);

        expect(result.noLongerOnDiscogs).toEqual([expect.objectContaining({ releaseId: 2, artist: 'Death', title: 'Symbolic', format: 'Vinyl' })]);
    });

    it('never reports a want kept only in Musivault for removal, but counts it', () => {
        const result = compareWantlist([entry(1)], [want(1), want(7, 'musivault'), want(8, 'musivault')]);

        expect(result.noLongerOnDiscogs).toEqual([]);
        expect(result.localOnly).toBe(2);
    });

    it('does not count a local want that is on Discogs as local only: it is known, to be linked', () => {
        const result = compareWantlist([entry(7)], [want(7, 'musivault')]);

        expect(result.localOnly).toBe(0);
        expect(result.known.map(e => e.id)).toEqual([7]);
        expect(result.newOnDiscogs).toEqual([]);
    });

    it('counts a release once even if Discogs lists it twice', () => {
        expect(compareWantlist([entry(1), entry(1)], []).total).toBe(1);
    });

    it('gives empty results for empty inputs, and leaves its arguments alone', () => {
        expect(compareWantlist([], [])).toEqual({ total: 0, newOnDiscogs: [], known: [], noLongerOnDiscogs: [], localOnly: 0 });
        const wants = [want(1)];
        const copy = structuredClone(wants);
        compareWantlist([entry(2)], wants);
        expect(wants).toEqual(copy);
    });
});

describe('syncKnownWants', () => {
    beforeEach(() => bulkWrite.mockReset());

    it('refreshes the known wants and makes a local one the Discogs one, with its date', async () => {
        await syncKnownWants(userId, [entry(1)]);

        const { filter, update, upsert } = bulkWrite.mock.calls[0][0][0].updateOne;
        expect(filter).toEqual({ user: userId, releaseId: 1 });
        expect(upsert).toBe(true);
        expect(update.$set).toMatchObject({ origin: 'discogs', dateAdded: new Date('2024-03-01T10:00:00-08:00') });
    });

    it('unsets a field Discogs no longer has instead of storing null', async () => {
        await syncKnownWants(userId, [entry(1, { cover_image: undefined })]);

        const { update } = bulkWrite.mock.calls[0][0][0].updateOne;
        expect(update.$set).not.toHaveProperty('cover');
        expect(update.$unset).toHaveProperty('cover');
    });

    it('writes nothing when there is nothing known', async () => {
        await syncKnownWants(userId, []);

        expect(bulkWrite).not.toHaveBeenCalled();
    });
});

describe('planWantlistApply', () => {
    const comparison = compareWantlist([entry(1), entry(2)], [want(1), want(9)]);

    it('plans the ticked rows that still hold', () => {
        const plan = planWantlistApply(comparison, { add: [2], remove: [9] });

        expect(plan.adds.map(e => e.id)).toEqual([2]);
        expect(plan.removes.map(w => w.releaseId)).toEqual([9]);
        expect(plan.skipped).toBe(0);
    });

    it('skips a ticked row that no longer holds, without guessing', () => {
        // 1 is already a want, 5 was never reported, 10 was never a want.
        const plan = planWantlistApply(comparison, { add: [1, 5], remove: [10] });

        expect(plan.adds).toEqual([]);
        expect(plan.removes).toEqual([]);
        expect(plan.skipped).toBe(3);
    });

    it('skips everything ticked when the wantlist could not be read', () => {
        const plan = planWantlistApply(null, { add: [2], remove: [9] });

        expect(plan).toEqual({ adds: [], removes: [], skipped: 2 });
    });

    it('does not remove a want that is only in Musivault', () => {
        const withLocal = compareWantlist([], [want(9, 'musivault')]);

        expect(planWantlistApply(withLocal, { add: [], remove: [9] }).removes).toEqual([]);
    });
});

describe('applyWantlistPlan', () => {
    beforeEach(() => {
        bulkWrite.mockReset();
        deleteMany.mockReset();
        discogsRequest.mockReset();
        deleteMany.mockResolvedValue({ deletedCount: 1 });
    });

    it('copies the new wants from their entries, without calling Discogs', async () => {
        const result = await applyWantlistPlan(userId, { adds: [entry(2), entry(3)], removes: [], skipped: 0 });

        expect(result).toEqual({ added: 2, removed: 0 });
        expect(bulkWrite.mock.calls[0][0]).toHaveLength(2);
        expect(discogsRequest).not.toHaveBeenCalled();
        expect(deleteMany).not.toHaveBeenCalled();
    });

    it('deletes only wants copied from Discogs, only the user\'s, only the ticked ones', async () => {
        const result = await applyWantlistPlan(userId, { adds: [], removes: [{ releaseId: 9 } as never], skipped: 0 });

        expect(result).toEqual({ added: 0, removed: 1 });
        expect(deleteMany).toHaveBeenCalledWith({ user: userId, origin: 'discogs', releaseId: { $in: [9] } });
    });
});
