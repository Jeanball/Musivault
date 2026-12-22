import { client } from './client';
import type { CollectionItem } from '../types/collection.types';
import type { CustomFieldValues } from '../types/customFields.types';
import type { FormatDetails } from '../types/album.types';
import type { ImportLog, ImportStarted } from '../types/import.types';

export interface CollectionSyncInfo {
    nextAutoSyncAt: string | null;
    lastSyncedAt: string | null;
    ttlHours: number;
}

/** One point of the value history. `value` is USD, converted on render. */
export interface ValuePoint {
    date: string;
    value: number;
    itemCount: number;
}

export type ValueChangePeriod = '30d' | '90d' | '1y' | 'all';

export interface ValueMoverItem {
    itemId: string;
    albumId: string;
    discogsId: number;
    title: string;
    artist: string;
    coverImage: string;
    mediaCondition: string | null;
    startDate: string;
    endDate: string;
    startValue: number;
    currentValue: number;
    changeAmount: number;
    changePercent: number;
}

export interface ValueMoversResponse {
    period: ValueChangePeriod;
    trackedCount: number;
    comparedCount: number;
    items: ValueMoverItem[];
}

export interface ItemPricePoint {
    date: string;
    value: number;
}

export interface ItemPriceHistoryResponse {
    eligible: boolean;
    condition: string;
    currency: string;
    points: ItemPricePoint[];
}

export async function getCollection(
    sort?: 'latest',
    limit?: number
): Promise<CollectionItem[]> {
    const { data } = await client.get<CollectionItem[]>('/collection', {
        params: { ...(sort ? { sort } : {}), ...(limit ? { limit } : {}) }
    });
    return data;
}

export async function getCollectionItem(itemId: string): Promise<CollectionItem> {
    const { data } = await client.get<CollectionItem>(`/collection/${itemId}`);
    return data;
}

export async function getSyncInfo(): Promise<CollectionSyncInfo> {
    const { data } = await client.get<CollectionSyncInfo>('/collection/sync-info');
    return data;
}

export async function getValueHistory(): Promise<ValuePoint[]> {
    const { data } = await client.get<ValuePoint[]>('/collection/value-history');
    return data;
}

export async function getValueMovers(
    period: ValueChangePeriod = 'all'
): Promise<ValueMoversResponse> {
    const { data } = await client.get<ValueMoversResponse>('/collection/value-movers', {
        params: { period },
    });
    return data;
}

export async function getItemPriceHistory(itemId: string): Promise<ItemPriceHistoryResponse> {
    const { data } = await client.get<ItemPriceHistoryResponse>(`/collection/${itemId}/price-history`);
    return data;
}

/** Adds a Discogs release; the payload is the release details plus a format. */
export async function addToCollection(
    payload: Record<string, unknown>
): Promise<{ item: CollectionItem }> {
    const { data } = await client.post<{ item: CollectionItem }>('/collection', payload);
    return data;
}

export async function updateCollectionItem(
    itemId: string,
    patch: Partial<{
        mediaCondition: string | null;
        sleeveCondition: string | null;
        customFields: CustomFieldValues;
    }>
): Promise<CollectionItem> {
    const { data } = await client.put<CollectionItem>(`/collection/${itemId}`, patch);
    return data;
}

export async function removeFromCollection(itemId: string): Promise<void> {
    await client.delete(`/collection/${itemId}`);
}

export async function syncItemPrice(itemId: string): Promise<CollectionItem> {
    const { data } = await client.post<CollectionItem>(`/collection/${itemId}/sync-price`, {});
    return data;
}

/**
 * Re-read the album from Discogs and update what changed. Leaves the user's own data
 * (condition, notes, custom fields, price) alone. `changed` lists the fields that differed.
 */
export async function refreshItemFromDiscogs(itemId: string): Promise<{ item: CollectionItem; changed: string[] }> {
    const { data } = await client.post<{ item: CollectionItem; changed: string[] }>(`/collection/${itemId}/refresh`, {});
    return data;
}

export async function rematchAlbum(
    itemId: string,
    payload: { newDiscogsId: number; format: FormatDetails }
): Promise<void> {
    await client.post(`/collection/${itemId}/rematch`, payload);
}

export async function ignoreFormatAlert(itemId: string): Promise<CollectionItem> {
    const { data } = await client.post<CollectionItem>(`/collection/${itemId}/ignore-format-alert`, {});
    return data;
}

export async function restoreFormatAlert(itemId: string): Promise<CollectionItem> {
    const { data } = await client.post<CollectionItem>(`/collection/${itemId}/restore-format-alert`, {});
    return data;
}

/**
 * Manual album entry. Content-Type is deliberately left unset: axios derives
 * multipart/form-data and appends the boundary itself for a FormData body.
 */
export async function addManualAlbum(form: FormData): Promise<{ item: CollectionItem }> {
    const { data } = await client.post<{ item: CollectionItem }>('/collection/manual', form);
    return data;
}

/**
 * Edit a manually added album. Multipart because a replacement cover can come
 * with the same request as the metadata.
 */
export async function updateManualAlbum(itemId: string, form: FormData): Promise<{ item: CollectionItem }> {
    const { data } = await client.put<{ item: CollectionItem }>(`/collection/${itemId}/manual`, form);
    return data;
}

/**
 * Edit the metadata of a Discogs album on this user's copy. Multipart because a
 * replacement cover can come with the same request. The shared album is never
 * touched: the server stores the changes as per-user overrides.
 */
export async function updateDiscogsAlbum(itemId: string, form: FormData): Promise<{ item: CollectionItem }> {
    const { data } = await client.put<{ item: CollectionItem }>(`/collection/${itemId}/album`, form);
    return data;
}

/** Drop the local edits and show the shared Discogs album again. */
export async function restoreDiscogsAlbum(itemId: string): Promise<{ item: CollectionItem; restored: boolean }> {
    const { data } = await client.post<{ item: CollectionItem; restored: boolean }>(
        `/collection/${itemId}/album/restore`,
        {}
    );
    return data;
}

export async function startCsvImport(file: File): Promise<ImportStarted> {
    const form = new FormData();
    form.append('file', file);
    const { data } = await client.post<ImportStarted>('/collection/import', form);
    return data;
}

/** Blank CSV template with the columns the importer understands. */
export async function downloadCsvTemplate(): Promise<Blob> {
    const { data } = await client.get<Blob>('/collection/template', {
        responseType: 'blob'
    });
    return data;
}

/** CSV backup of the whole collection, ready to be saved as a file. */
export async function exportCollection(): Promise<Blob> {
    const { data } = await client.get<Blob>('/collection/export', {
        responseType: 'blob'
    });
    return data;
}

export async function getImportLog(logId: string): Promise<ImportLog> {
    const { data } = await client.get<ImportLog>(`/collection/import/logs/${logId}`);
    return data;
}

export async function downloadImportLog(logId: string): Promise<Blob> {
    const { data } = await client.get<Blob>(`/collection/import/logs/${logId}/download`, {
        responseType: 'blob'
    });
    return data;
}

/** Distinct styles across the user's collection, sorted alphabetically. */
export async function getCollectionStyles(): Promise<string[]> {
    const { data } = await client.get<string[]>('/collection/styles');
    return data;
}
