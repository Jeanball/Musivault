import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';

const { wants, users, discogsRequest, wantUpdateOne, userUpdateOne } = vi.hoisted(() => ({
    wants: [] as { _id: unknown; releaseId: number }[],
    users: [] as { _id: unknown; preferences?: { preferredCurrency?: string }; discogs?: { enabled: boolean; source: string; username: string; needsReconnect?: boolean } }[],
    discogsRequest: vi.fn(),
    wantUpdateOne: vi.fn(async () => undefined),
    userUpdateOne: vi.fn(async () => undefined)
}));

/** A mongoose-like query: awaitable, with the chained methods returning the same value. */
const query = <T>(value: T) => {
    const q: Promise<T> & Record<string, unknown> = Promise.resolve(value) as never;
    for (const name of ['select', 'sort', 'lean']) q[name] = () => q;
    return q;
};

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/User', () => ({
    default: { findById: vi.fn((id: unknown) => query(users.find(u => String(u._id) === String(id)) ?? null)), updateOne: userUpdateOne }
}));
vi.mock('../models/WantItem', () => ({ default: { find: vi.fn(() => query(wants)), updateOne: wantUpdateOne } }));
vi.mock('../models/CollectionItem', () => ({ default: {} }));
vi.mock('../models/DiscogsSyncReport', () => ({ default: {} }));
vi.mock('../utils/discogs.utils', async importOriginal => ({
    ...(await importOriginal<typeof import('../utils/discogs.utils')>()),
    discogsRequest,
    delay: async () => undefined
}));

import { currencyFor, getPriceCheck, marketOf, startPriceCheck } from './wantlistPrices.service';
import { encryptSecret } from '../utils/crypto.utils';

const NOW = new Date('2026-12-04T10:00:00Z');
const rejected = (status: number) => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } });
const addWants = (...ids: number[]) => { wants.length = 0; ids.forEach(releaseId => wants.push({ _id: new mongoose.Types.ObjectId(), releaseId })); };
const addUser = (over: Partial<(typeof users)[number]> = {}) => {
    const user = { _id: new mongoose.Types.ObjectId(), ...over };
    users.push(user);
    return user._id as mongoose.Types.ObjectId;
};

describe('marketOf', () => {
    it('reads the count and the lowest price', () => {
        expect(marketOf({ num_for_sale: 3, lowest_price: { value: 85, currency: 'EUR' } }, NOW))
            .toEqual({ forSale: 3, lowest: 85, currency: 'EUR', checkedAt: NOW });
    });

    it.each([
        ['no copies', { num_for_sale: 0, lowest_price: null }],
        ['a count but no price', { num_for_sale: 2, lowest_price: null }],
        ['a zero price', { num_for_sale: 2, lowest_price: { value: 0, currency: 'EUR' } }]
    ])('has no price for %s', (_name, stats) => {
        expect(marketOf(stats, NOW).lowest).toBeUndefined();
    });

    it('counts a release blocked from sale as nothing for sale', () => {
        expect(marketOf({ num_for_sale: 4, blocked_from_sale: true, lowest_price: { value: 9, currency: 'EUR' } }, NOW))
            .toEqual({ forSale: 0, checkedAt: NOW });
    });

    it('handles a missing answer', () => {
        expect(marketOf(undefined, NOW)).toEqual({ forSale: 0, checkedAt: NOW });
    });
});

describe('currencyFor', () => {
    it('uses the preferred currency when Discogs quotes it, in any case', () => {
        expect(currencyFor('EUR')).toBe('EUR');
        expect(currencyFor('gbp')).toBe('GBP');
    });

    it('falls back to USD for one Discogs does not quote, or none', () => {
        expect(currencyFor('HUF')).toBe('USD');
        expect(currencyFor(undefined)).toBe('USD');
    });
});

describe('startPriceCheck', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        users.length = 0;
        process.env.DISCOGS_KEY = 'key';
        process.env.DISCOGS_SECRET = 'secret';
        process.env.DISCOGS_PAT = 'server-token';
    });

    it('saves the market of every want as it goes, in the user currency, and reports progress', async () => {
        const userId = addUser({ preferences: { preferredCurrency: 'EUR' } });
        addWants(10, 20);
        discogsRequest
            .mockResolvedValueOnce({ num_for_sale: 3, lowest_price: { value: 85, currency: 'EUR' } })
            .mockResolvedValueOnce({ num_for_sale: 0, lowest_price: null });

        const { state, finished } = await startPriceCheck(userId);
        expect(state.total).toBe(2);
        await finished;

        expect(state).toMatchObject({ status: 'completed', done: 2, total: 2 });
        expect(getPriceCheck(userId)).toBe(state);
        expect(discogsRequest).toHaveBeenNthCalledWith(1, '/marketplace/stats/10', { curr_abbr: 'EUR' }, expect.objectContaining({ token: undefined }));
        expect(wantUpdateOne.mock.calls[0][1]).toMatchObject({ $set: { market: { forSale: 3, lowest: 85, currency: 'EUR' } } });
        expect(wantUpdateOne.mock.calls[1][1].$set.market).toMatchObject({ forSale: 0 });
    });

    it("uses the user's own Discogs token when connected, otherwise the server's API credentials", async () => {
        const userId = addUser({ discogs: { enabled: true, source: 'server', username: 'alex' } });
        addWants(10);
        discogsRequest.mockResolvedValue({ num_for_sale: 1, lowest_price: { value: 5, currency: 'USD' } });

        await (await startPriceCheck(userId)).finished;

        expect(discogsRequest.mock.calls[0][2]).toMatchObject({ token: 'server-token' });
    });

    it('works without a Discogs account, on the server credentials', async () => {
        const userId = addUser();
        addWants(10);
        discogsRequest.mockResolvedValue({ num_for_sale: 1, lowest_price: { value: 5, currency: 'USD' } });

        const { state, finished } = await startPriceCheck(userId);
        await finished;

        expect(state.status).toBe('completed');
        expect(discogsRequest.mock.calls[0][2].token).toBeUndefined();
    });

    it('refuses when there is neither a token nor server credentials', async () => {
        delete process.env.DISCOGS_KEY;
        const userId = addUser();
        addWants(10);

        await expect(startPriceCheck(userId)).rejects.toMatchObject({ code: 'unavailable' });
        expect(discogsRequest).not.toHaveBeenCalled();
    });

    it('refuses when the stored token needs reconnecting', async () => {
        const userId = addUser({ discogs: { enabled: true, source: 'server', username: 'alex', needsReconnect: true } });
        addWants(10);

        await expect(startPriceCheck(userId)).rejects.toMatchObject({ code: 'needsReconnect' });
    });

    it('asks to reconnect, and flags it, when the stored token can no longer be decrypted', async () => {
        vi.stubEnv('ENCRYPTION_KEY', 'the-old-key');
        const tokenEncrypted = encryptSecret('their-token');
        vi.stubEnv('ENCRYPTION_KEY', 'the-new-key');
        const userId = addUser({ discogs: { enabled: true, source: 'own', username: 'alex', tokenEncrypted } as never });
        addWants(10);

        await expect(startPriceCheck(userId)).rejects.toMatchObject({ code: 'needsReconnect' });
        expect(userUpdateOne).toHaveBeenCalledWith({ _id: userId }, { $set: { 'discogs.needsReconnect': true } });
        expect(discogsRequest).not.toHaveBeenCalled();
        vi.unstubAllEnvs();
    });

    it('completes at once for an empty wantlist, without calling Discogs', async () => {
        const userId = addUser();
        addWants();

        const { state } = await startPriceCheck(userId);

        expect(state).toMatchObject({ status: 'completed', total: 0 });
        expect(discogsRequest).not.toHaveBeenCalled();
    });

    it('returns the check that is already running instead of starting another', async () => {
        const userId = addUser();
        addWants(10);
        let release!: (value: unknown) => void;
        discogsRequest.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));

        const first = await startPriceCheck(userId);
        const second = await startPriceCheck(userId);

        expect(second.state).toBe(first.state);
        release({ num_for_sale: 0 });
        await first.finished;
        expect(discogsRequest).toHaveBeenCalledTimes(1);
    });

    it('skips a release that fails and carries on with the rest', async () => {
        const userId = addUser();
        addWants(10, 20);
        discogsRequest.mockRejectedValueOnce(rejected(404)).mockResolvedValueOnce({ num_for_sale: 1, lowest_price: { value: 5, currency: 'USD' } });

        const { state, finished } = await startPriceCheck(userId);
        await finished;

        expect(state).toMatchObject({ status: 'completed', done: 2 });
        expect(wantUpdateOne).toHaveBeenCalledTimes(1);
    });

    it('gives up after five failures in a row, keeping what it saved', async () => {
        const userId = addUser();
        addWants(1, 2, 3, 4, 5, 6, 7);
        discogsRequest.mockResolvedValueOnce({ num_for_sale: 1, lowest_price: { value: 5, currency: 'USD' } }).mockRejectedValue(rejected(500));

        const { state, finished } = await startPriceCheck(userId);
        await finished;

        expect(state).toMatchObject({ status: 'error', errorCode: 'failed' });
        expect(wantUpdateOne).toHaveBeenCalledTimes(1);
        expect(discogsRequest).toHaveBeenCalledTimes(6);
    });

    it('stops and marks the connection when Discogs rejects the token', async () => {
        const userId = addUser({ discogs: { enabled: true, source: 'server', username: 'alex' } });
        addWants(10, 20);
        discogsRequest.mockRejectedValue(rejected(401));

        const { state, finished } = await startPriceCheck(userId);
        await finished;

        expect(state).toMatchObject({ status: 'error', errorCode: 'needsReconnect' });
        expect(userUpdateOne).toHaveBeenCalledWith({ _id: userId }, { $set: { 'discogs.needsReconnect': true } });
        expect(discogsRequest).toHaveBeenCalledTimes(1);
    });
});
