import { client } from './client';
import type { Wantlist, WantlistRefreshResult } from '../types/wantlist.types';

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
