import { client } from './client';
import type { PriceCheck, Wantlist, WantlistRefreshResult, WantStatus } from '../types/wantlist.types';

/** The user's wants, and whether the Discogs wantlist can be copied (read from the stored connection, no Discogs call). */
export async function getWantlist(signal?: AbortSignal): Promise<Wantlist> {
    const { data } = await client.get<Wantlist>('/wantlist', { signal });
    return data;
}

/**
 * Copy the Discogs wantlist into Musivault: adds new wants, refreshes known ones, removes none.
 * Takes as long as Discogs does (one call per 100 wants). Rejects with a 400 when no Discogs account is
 * connected, a 409 when the token needs reconnecting or another Discogs job is running.
 */
export async function refreshWantlist(): Promise<WantlistRefreshResult> {
    const { data } = await client.post<WantlistRefreshResult>('/wantlist/refresh');
    return data;
}

/** Whether a release is on the wantlist, and where the want comes from. `null` when it isn't. */
export async function getWantStatus(releaseId: number | string, signal?: AbortSignal): Promise<WantStatus | null> {
    const { data } = await client.get<{ want: WantStatus | null }>(`/wantlist/status/${releaseId}`, { signal });
    return data.want;
}

/** Put a release on the wantlist, kept only in Musivault. Does nothing when it is already there. */
export async function addToWantlist(releaseId: number | string): Promise<WantStatus> {
    const { data } = await client.post<{ want: WantStatus }>('/wantlist', { releaseId: Number(releaseId) });
    return data.want;
}

/** Remove a want kept only in Musivault. Rejects with a 409 for one copied from Discogs: remove it there. */
export async function removeFromWantlist(wantId: string): Promise<void> {
    await client.delete(`/wantlist/${wantId}`);
}

/**
 * Start checking the copies for sale and the lowest price of every want, in the background (about a second
 * per want). Poll `getWantlist` for progress. Rejects with a 409 when the Discogs token needs reconnecting
 * and a 400 when the server has no Discogs credentials.
 */
export async function startPriceCheck(): Promise<PriceCheck> {
    const { data } = await client.post<{ priceCheck: PriceCheck }>('/wantlist/prices/refresh');
    return data.priceCheck;
}
