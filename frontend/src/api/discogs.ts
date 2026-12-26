import { client } from './client';
import type { DiscogsResult, ArtistResult, ArtistPageData, LabelInfo } from '../types/discogs.types';
import type { AlbumDetails } from '../types/album.types';
import type { ConditionPrices } from '../types/collection.types';

export type LookupType = 'discogsId' | 'catno';

/** Search Discogs albums (masters and orphan releases) without fetching artist hits. */
export async function searchDiscogsAlbums(
    query: string,
    signal?: AbortSignal
): Promise<DiscogsResult[]> {
    const { data } = await client.get<DiscogsResult[]>('/discogs/search', {
        params: { q: query },
        signal
    });
    return Array.isArray(data) ? data : [];
}

/** The search bar always needs both lists, so they are fetched together. */
export async function searchAll(
    query: string,
    signal?: AbortSignal
): Promise<{ albums: DiscogsResult[]; artists: ArtistResult[] }> {
    const [albums, artists] = await Promise.all([
        client.get<DiscogsResult[]>('/discogs/search', { params: { q: query }, signal }),
        client.get<ArtistResult[]>('/discogs/search/artists', { params: { q: query }, signal })
    ]);
    return {
        albums: Array.isArray(albums.data) ? albums.data : [],
        artists: Array.isArray(artists.data) ? artists.data : []
    };
}

export async function searchByBarcode(barcode: string): Promise<DiscogsResult[]> {
    const { data } = await client.get<DiscogsResult[]>('/discogs/search/barcode', {
        params: { barcode }
    });
    return data;
}

export async function lookup(ref: string, type: LookupType): Promise<DiscogsResult[]> {
    const { data } = await client.get<DiscogsResult[]>('/discogs/lookup', {
        params: { ref, type }
    });
    return data;
}

export async function getRelease(releaseId: number | string): Promise<AlbumDetails> {
    const { data } = await client.get<AlbumDetails>(`/discogs/release/${releaseId}`);
    return data;
}

/** Marketplace price suggestions. Null when Discogs has no data for the release. */
export async function getReleasePrice(
    releaseId: number,
    signal?: AbortSignal
): Promise<ConditionPrices | null> {
    const { data } = await client.get<ConditionPrices | null>(`/discogs/release/${releaseId}/price`, { signal });
    return data;
}

/** Resolve a label by Discogs id, or by name for albums saved before ids were stored. */
export async function getLabelInfo(params: { id?: number; name?: string }): Promise<LabelInfo> {
    const { data } = await client.get<LabelInfo>('/discogs/label', {
        params: params.id ? { id: params.id } : { name: params.name }
    });
    return data;
}

/** The whole discography: sorting and filtering happen on the page. */
export async function getArtistReleases(artistId: string): Promise<ArtistPageData> {
    const { data } = await client.get<ArtistPageData>(`/discogs/artist/${artistId}/releases`);
    return data;
}

export async function getMasterVersions<T>(masterId: string): Promise<T> {
    const { data } = await client.get<T>(`/discogs/master/${masterId}/versions`);
    return data;
}
