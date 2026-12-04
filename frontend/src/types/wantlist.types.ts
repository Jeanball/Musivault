/** The copies for sale of a release as of the last price check. */
export interface WantMarket {
    /** Copies for sale anywhere; 0 when there are none. */
    forSale: number;
    /** The lowest asking price, without shipping. Absent when nothing is for sale. */
    lowest?: number;
    currency?: string;
    /** ISO date of the check. */
    checkedAt: string;
}

/** A wanted release that is already in the collection. */
export interface WantOwned {
    /** The first copy, to link to. */
    itemId: string;
    /** The condition of each copy; empty when condition grading is not in use. */
    copies: { mediaCondition?: string; sleeveCondition?: string }[];
}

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
    /** Absent before the first price check. */
    market?: WantMarket;
    /** This exact release is in the collection. */
    owned?: WantOwned;
    /** Collection records with the same artist and title but another release (a guess); not set when `owned` is. */
    otherPressings?: number;
}

/** What a refresh from Discogs did. Nothing is ever removed. */
export interface WantlistRefreshResult {
    added: number;
    updated: number;
    total: number;
}

/** Whether the Discogs wantlist can be copied: not connected, needs reconnecting, or connected. */
export type WantlistConnection = 'connected' | 'needsReconnect' | 'notConnected';

/** Progress of a price check. Kept by the server in memory: `null` when none ran since it started. */
export interface PriceCheck {
    status: 'queued' | 'running' | 'completed' | 'error';
    done: number;
    total: number;
    startedAt: string;
    finishedAt?: string;
    errorCode?: 'needsReconnect' | 'failed';
}

export interface Wantlist {
    wants: WantItem[];
    connection: WantlistConnection;
    priceCheck: PriceCheck | null;
}

/** Where a want comes from, and its id (needed to remove one kept only in Musivault). */
export interface WantStatus {
    _id: string;
    origin: 'discogs' | 'musivault';
}
