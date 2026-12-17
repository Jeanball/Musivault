import mongoose from 'mongoose';
import WantItem, { IWantMarket } from '../models/WantItem';
import User from '../models/User';
import { logger } from '../config/logger.config';
import { discogsRequest, hasCredentials, withRateLimitRetry } from '../utils/discogs.utils';
import { DiscogsCheckError, enqueueJob, flagRejectedToken, resolveToken, StoredTokenError } from './discogsSync.service';

/** Currencies the Discogs marketplace quotes prices in. */
export const DISCOGS_CURRENCIES = ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'JPY', 'CHF', 'MXN', 'BRL', 'NZD', 'SEK', 'ZAR'];

/** After this many records in a row fail, the check gives up: Discogs is down or refusing us. */
const MAX_CONSECUTIVE_FAILURES = 5;

/** The currency to ask Discogs for: the user's own when Discogs quotes it, otherwise USD. */
export function currencyFor(preferred: string | undefined): string {
    const wanted = preferred?.toUpperCase();
    return wanted && DISCOGS_CURRENCIES.includes(wanted) ? wanted : 'USD';
}

/** The part of `/marketplace/stats/{id}` the check reads. */
export interface DiscogsMarketStats {
    lowest_price?: { value: number; currency: string } | null;
    num_for_sale?: number;
    blocked_from_sale?: boolean;
}

/**
 * What a stats answer means for a want. A release blocked from sale, or with no price, counts as nothing
 * for sale. The price is the lowest asking price anywhere, without shipping. Pure.
 */
export function marketOf(stats: DiscogsMarketStats | null | undefined, checkedAt: Date): IWantMarket {
    const lowest = stats?.lowest_price;
    const forSale = stats?.blocked_from_sale ? 0 : Math.max(0, stats?.num_for_sale ?? 0);
    if (forSale === 0 || !lowest || !(lowest.value > 0)) return { forSale, checkedAt };
    return { forSale, lowest: lowest.value, currency: lowest.currency, checkedAt };
}

/** Progress of a user's price check. Held in memory: after a restart there is none, and the saved prices stay. */
export interface PriceCheckState {
    status: 'queued' | 'running' | 'completed' | 'error';
    done: number;
    total: number;
    startedAt: Date;
    finishedAt?: Date;
    errorCode?: 'needsReconnect' | 'failed';
}

const checks = new Map<string, PriceCheckState>();

/** The user's latest price check since the server started, or null. */
export function getPriceCheck(userId: mongoose.Types.ObjectId): PriceCheckState | null {
    return checks.get(String(userId)) ?? null;
}

/**
 * Ask Discogs for the number of copies for sale and the lowest price of every want, in the background.
 * One call per want, paced by `RATE_LIMIT_MS` and queued behind other Discogs jobs, so 280 wants take about
 * five minutes. Each result is saved as it arrives, so the page can show them while the check runs. Uses
 * the user's own Discogs token when connected, otherwise the server's API credentials; the price is
 * quoted in the user's currency when Discogs offers it. Gives up after a run of failures, keeping what it
 * has. Returns the state straight away, with a promise for when the job has run; a check already queued or
 * running is returned instead of starting another.
 * @throws DiscogsCheckError `needsReconnect` when the stored token was rejected, `unavailable` when there is
 *   neither a usable token nor server credentials
 */
export async function startPriceCheck(userId: mongoose.Types.ObjectId): Promise<{ state: PriceCheckState; finished: Promise<void> }> {
    const key = String(userId);
    const running = checks.get(key);
    if (running && (running.status === 'queued' || running.status === 'running')) {
        return { state: running, finished: Promise.resolve() };
    }

    const user = await User.findById(userId).select('+discogs.tokenEncrypted preferences.preferredCurrency');
    if (user?.discogs?.enabled && user.discogs.needsReconnect) {
        throw new DiscogsCheckError('needsReconnect', 'Discogs no longer accepts the stored token.');
    }
    let token: string | undefined;
    if (user?.discogs?.enabled) {
        try {
            token = resolveToken(user);
        } catch (error) {
            if (error instanceof StoredTokenError) {
                await flagRejectedToken(userId, error);
                throw new DiscogsCheckError('needsReconnect', 'The stored Discogs token can\'t be used.');
            }
            throw error;
        }
    }
    if (!token && !hasCredentials()) {
        throw new DiscogsCheckError('unavailable', 'No Discogs credentials are configured on this server.');
    }
    const currency = currencyFor(user?.preferences?.preferredCurrency);

    const wants = await WantItem.find({ user: userId }).sort({ dateAdded: -1 }).select('releaseId').lean();
    const state: PriceCheckState = { status: 'queued', done: 0, total: wants.length, startedAt: new Date() };
    checks.set(key, state);
    if (wants.length === 0) {
        state.status = 'completed';
        state.finishedAt = new Date();
        return { state, finished: Promise.resolve() };
    }

    const finished = enqueueJob(userId, async () => {
        state.status = 'running';
        let failures = 0;
        for (const [index, want] of wants.entries()) {
            try {
                const stats = await withRateLimitRetry(
                    () => discogsRequest<DiscogsMarketStats>(
                        `/marketplace/stats/${want.releaseId}`,
                        { curr_abbr: currency },
                        { token, applyRateLimit: index > 0 }
                    ),
                    { context: `wantlist price of release ${want.releaseId}` }
                );
                await WantItem.updateOne({ _id: want._id }, { $set: { market: marketOf(stats, new Date()) } });
                failures = 0;
            } catch (error) {
                if (token && await flagRejectedToken(userId, error)) {
                    state.status = 'error';
                    state.errorCode = 'needsReconnect';
                    state.finishedAt = new Date();
                    return;
                }
                logger.warn({ err: error, releaseId: want.releaseId }, '[Wantlist] Price check failed for a release');
                if (++failures >= MAX_CONSECUTIVE_FAILURES) {
                    state.status = 'error';
                    state.errorCode = 'failed';
                    state.finishedAt = new Date();
                    return;
                }
            }
            state.done = index + 1;
        }
        state.status = 'completed';
        state.finishedAt = new Date();
        logger.info({ userId: key, total: wants.length }, '[Wantlist] Price check completed');
    }).catch(error => {
        logger.error({ err: error, userId: key }, '[Wantlist] Price check crashed');
        state.status = 'error';
        state.errorCode = 'failed';
        state.finishedAt = new Date();
    });
    return { state, finished };
}
