/** A release on the user's wantlist, as the backend stores it. */
export interface WantItem {
    _id: string;
    /** Discogs release id. */
    releaseId: number;
    /** Shared by the pressings of one album; absent when the release has no master. */
    masterId?: number;
    artist: string;
    title: string;
    year?: number;
    thumb?: string;
    cover?: string;
    format?: string;
    formatDescriptions: string[];
    label?: string;
    catno?: string;
    genres: string[];
    styles: string[];
    /** When it was added to the Discogs wantlist (ISO date). */
    dateAdded: string;
    origin: 'discogs' | 'musivault';
}

/** What a refresh from Discogs did. Nothing is ever removed. */
export interface WantlistRefreshResult {
    added: number;
    updated: number;
    total: number;
}

/** Whether the Discogs wantlist can be copied: not connected, needs reconnecting, or connected. */
export type WantlistConnection = 'connected' | 'needsReconnect' | 'notConnected';

export interface Wantlist {
    wants: WantItem[];
    connection: WantlistConnection;
}

/** Where a want comes from, and its id (needed to remove one kept only in Musivault). */
export interface WantStatus {
    _id: string;
    origin: 'discogs' | 'musivault';
}
