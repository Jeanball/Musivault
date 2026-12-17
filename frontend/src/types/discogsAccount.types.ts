export interface DiscogsConnection {
    enabled: boolean;
    source: 'server' | 'own';
    username: string;
    connectedAt: string;
    /** Discogs no longer accepts the stored token. */
    needsReconnect: boolean;
}

/** `available: false` with `reason: 'noEncryptionKey'` when the server has no `ENCRYPTION_KEY`. */
export type DiscogsAccountStatus =
    | {
        available: false;
        reason?: 'noEncryptionKey';
        /** Administrators only: whether `DISCOGS_KEY` + `DISCOGS_SECRET` and `DISCOGS_PAT` are set. */
        setup?: { apiKey: boolean; serverToken: boolean };
    }
    | { available: true; canUseServerAccount: boolean; connection: DiscogsConnection | null };

export interface DiscogsReportRelease {
    releaseId: number;
    instanceId: number;
    artist: string;
    title: string;
    year?: number;
    thumb?: string;
    format?: string;
    dateAdded: string;
    mediaCondition?: string;
    sleeveCondition?: string;
}

export interface DiscogsReportItem {
    itemId: string;
    artist: string;
    title: string;
    year?: string;
    format?: string;
    discogsId?: number;
}

export interface DiscogsReportMerged {
    item: DiscogsReportItem;
    release: DiscogsReportRelease;
    /** `instance`: the item's stored Discogs entry moved to this release (exact). `guess`: paired by artist, title, format and year. */
    match: 'instance' | 'guess';
}

/** Rows the check relates for the user to look at; see the backend's `IDiscogsReportFlag`. */
export interface DiscogsReportFlag {
    kind: 'possibleMove' | 'possibleDuplicate' | 'sharedRelease';
    item: DiscogsReportItem;
    release: DiscogsReportRelease;
    other?: DiscogsReportItem;
}

/** A matched record whose release details changed on Discogs; see the backend's `IDiscogsReportUpdated`. */
export interface DiscogsReportUpdated {
    item: DiscogsReportItem;
    fields: ('title' | 'artist' | 'year' | 'genres' | 'styles' | 'labels')[];
    /** Refreshing discards the user's local edits of this record. */
    locallyModified: boolean;
}

/** A want listed by the check: new on the Discogs wantlist, or no longer on it. */
export interface DiscogsReportWant {
    releaseId: number;
    artist: string;
    title: string;
    year?: number;
    thumb?: string;
    format?: string;
    dateAdded: string;
}

/**
 * The wantlist half of a check. `failed` when the wantlist could not be read; the collection result still
 * stands and the lists are empty.
 */
export interface DiscogsReportWantlist {
    status: 'completed' | 'failed';
    total: number;
    newOnDiscogs: DiscogsReportWant[];
    noLongerOnDiscogs: DiscogsReportWant[];
    /** Wants kept only in Musivault, not on Discogs. Information only. */
    localOnly: number;
    newCount: number;
    removedCount: number;
}

export interface DiscogsApplyFailure {
    kind: 'add' | 'relink' | 'wantAdd' | 'wantRemove';
    artist: string;
    title: string;
    releaseId: number;
    reason: string;
}

export interface DiscogsApply {
    status: 'queued' | 'running' | 'completed' | 'error';
    errorCode?: 'needsReconnect' | 'failed';
    phase: 'collection' | 'records' | 'dates';
    startedAt: string;
    finishedAt?: string;
    total: number;
    done: number;
    added: number;
    relinked: number;
    skipped: number;
    failed: number;
    useDiscogsDates: boolean;
    /** The user asked to stop; the job ends after the record it is on. */
    stopRequested?: boolean;
    /** The job ended early because it was stopped. */
    stopped?: boolean;
    datesUpdated: number;
    wantsAdded: number;
    wantsRemoved: number;
    instanceIdsStored: number;
    failures: DiscogsApplyFailure[];
}

/** What to apply: the rows the user ticked, and whether to take the dates added from Discogs. */
export interface DiscogsApplySelection {
    add: number[];
    relink: { itemId: string; releaseId: number }[];
    /** Release ids from the wantlist sections: new wants to copy, wants Discogs no longer lists to remove. */
    wantAdd: number[];
    wantRemove: number[];
    useDiscogsDates: boolean;
}

export interface DiscogsSyncReport {
    status: 'queued' | 'running' | 'completed' | 'error';
    errorCode?: 'needsReconnect' | 'failed';
    startedAt: string;
    finishedAt?: string;
    progress: { page: number; pages: number };
    username: string;
    counts: {
        discogs: number;
        matched: number;
        newOnDiscogs: number;
        merged: number;
        onlyInMusivault: number;
        dateDiffers: number;
    };
    newOnDiscogs: DiscogsReportRelease[];
    merged: DiscogsReportMerged[];
    onlyInMusivault: DiscogsReportItem[];
    /** Absent on reports saved before flags existed. */
    flags?: DiscogsReportFlag[];
    /** Absent on reports saved before this was compared. */
    updated?: DiscogsReportUpdated[];
    /** Absent on reports saved before the wantlist was checked. */
    wantlist?: DiscogsReportWantlist;
    apply?: DiscogsApply;
}

/** What the last check left to act on, wantlist included. Date differences and "only in Musivault" don't count. */
export interface DiscogsPendingSummary {
    finishedAt: string;
    /** New records, without those a possible move is flagged for. */
    newOnDiscogs: number;
    merged: number;
    flagged: number;
    /** Wants new on the Discogs wantlist, and wants Discogs no longer lists. */
    wantsNew: number;
    wantsRemoved: number;
}
