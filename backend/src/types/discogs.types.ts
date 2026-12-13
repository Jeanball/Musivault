/**
 * Discogs API type definitions
 * Centralized interfaces for all Discogs-related data structures
 */

// ===== Search Results =====

export interface DiscogsSearchResult {
    id: number;
    title: string;
    year: string;
    thumb: string;
    type: 'master' | 'release';
}

export interface DiscogsSearchResultExtended extends DiscogsSearchResult {
    master_id?: number; // Present on releases that have a master
    cover_image?: string;
    // Pressing details Discogs already returns with every search hit
    format?: string[];
    label?: string[];
    country?: string;
    catno?: string;
}

// ===== Release Details =====

export interface DiscogsFormat {
    name: string;
    qty: string;
    text?: string;
    descriptions?: string[];
}

export interface DiscogsTrack {
    position: string;
    title: string;
    duration: string;
    artists?: { name: string }[];
}

export interface DiscogsLabel {
    id?: number;
    name: string;
    catno?: string;
}

/** Raw response of GET /labels/{id} */
export interface DiscogsLabelResponse {
    id: number;
    name: string;
    profile?: string;
    /** Official websites of the label, most relevant first */
    urls?: string[];
    /** Discogs page of the label */
    uri?: string;
    images?: { type: string; uri: string; uri150?: string }[];
}

/** Label info exposed to the frontend */
export interface CleanedLabelInfo {
    discogsId: number;
    name: string;
    profile: string;
    /** Best guess at the label's own website, empty when unknown */
    officialUrl: string;
    /** Every external link Discogs knows about (socials, Bandcamp, ...) */
    urls: string[];
    discogsUrl: string;
    image: string;
}

export interface DiscogsReleaseResponse {
    id: number;
    master_id?: number;
    title: string;
    artists: { name: string }[];
    year: string;
    /** Country of the pressing, as Discogs spells it ("US", "UK & Europe"). */
    country?: string;
    /** Release date: "2007-04-10", or only "2007-04" / "2007" when Discogs doesn't know more. */
    released?: string;
    images: { type: string; uri: string; uri150?: string }[];
    formats: DiscogsFormat[];
    genres?: string[];
    styles?: string[];
    tracklist?: DiscogsTrack[];
    labels?: DiscogsLabel[];
}

// ===== Master/Versions =====

export interface DiscogsMasterDetailsResponse {
    title: string;
    artists?: { name: string }[];
    main_release?: number;
    images?: { uri: string }[];
    filter_facets?: { id: string; values: { value: string; count: number }[] }[];
}

export interface DiscogsVersion {
    id: number;
    title: string;
    format: string;
    label: string;
    country: string;
    released: string;
    /** Catalogue number; Discogs leaves it out when the label gave none. */
    catno?: string;
    major_formats: string[];
}

export interface DiscogsMasterVersionsResponse {
    versions: DiscogsVersion[];
    pagination?: { pages: number };
}

// ===== Artist =====

export interface DiscogsArtistResponse {
    name: string;
    images?: { uri: string }[];
}

export interface DiscogsArtistRelease {
    id: number;
    title: string;
    year: number;
    thumb: string;
    type: string;
    role: string;
    artist: string;
    main_release?: number;
    format?: string;
}

export interface DiscogsArtistReleasesResponse {
    releases: DiscogsArtistRelease[];
    pagination?: { pages: number };
}

export interface DiscogsMasterSearchResponse {
    results: DiscogsSearchResultExtended[];
    pagination?: { pages: number };
}

/** An album or EP, versus a single or a derived pressing (promo, test pressing). */
export type ArtistReleaseCategory = 'album' | 'other';

/** How much of a discography to load: the fast default, or every credit. */

// ===== API Response Types (cleaned for frontend) =====

export interface CleanedSearchResult {
    id: number;
    title: string;
    year: string;
    thumb: string;
    type: 'master' | 'release';
    /** Format descriptors ("Vinyl", "LP", "Album"), so a pressing can be told apart in the list */
    format?: string[];
    /** First label only: search hits list every reissue label and the rest is noise here */
    label?: string;
    country?: string;
    catno?: string;
}

export interface CleanedReleaseDetails {
    discogsId: number;
    master_id?: number;
    title: string;
    artist: string;
    year: string;
    /** Empty when Discogs has none. */
    country: string;
    /** The release date as Discogs gives it, as precise as it is known; empty when it has none. */
    released: string;
    cover_image: string;
    genres: string[];
    styles: string[];
    availableFormats: {
        name: string;
        descriptions: string[];
        text: string;
    }[];
    tracklist: {
        position: string;
        title: string;
        duration: string;
        artist: string;
    }[];
    labels: {
        discogsId?: number;
        name: string;
        catno: string;
    }[];
}

export interface CleanedMasterVersions {
    masterTitle: string;
    /** The master's artists joined with ", ", without Discogs' "(n)" suffixes; empty when Discogs lists none. */
    masterArtist: string;
    coverImage: string;
    main_release?: number;
    formatCounts: { [key: string]: number };
    countryCounts: { [key: string]: number };
    versions: {
        id: number;
        title: string;
        format: string;
        label: string;
        country: string;
        released: string;
        /** Catalogue number, empty when there is none; tells apart pressings that are otherwise alike. */
        catno: string;
        majorFormat: string;
    }[];
}

export interface CleanedArtistReleases {
    artist: {
        id: string;
        name: string;
        image: string;
    };
    albums: {
        id: number;
        title: string;
        year: number;
        thumb: string;
        type: 'master' | 'release';
        category: ArtistReleaseCategory;
        /** The Discogs format tags ("Vinyl", "7\"", "EP"…), empty when Discogs doesn't say; lets the client tell a 7" from an LP. */
        formats: string[];
    }[];
}

// ===== Service Types =====

/** Album fields taken from a full release (GET /releases/:id) */
export interface ReleaseAlbumFields {
    /** Absent when the release has no master. */
    masterId?: number;
    genres: string[];
    styles: string[];
    tracklist: { position: string; title: string; duration: string; artist: string }[];
    labels: { name: string; catno: string; discogsId?: number }[];
}

/** The release fields and formats are only set when the full release was fetched */
export interface FoundAlbumInfo extends Partial<ReleaseAlbumFields> {
    discogsId: number;
    title: string;
    artist: string;
    year: string;
    thumb: string;
    cover_image: string;
    format?: 'Vinyl' | 'CD';
    formats?: DiscogsFormat[];
}

/** Marketplace price suggestions, one amount per condition grade. */
export interface MarketplaceStats {
    mint: number | null;
    nearMint: number | null;
    veryGoodPlus: number | null;
    veryGood: number | null;
    goodPlus: number | null;
    good: number | null;
    fair: number | null;
    poor: number | null;
    currency: string;
}

// ===== User collection =====

/** One entry of `/users/{username}/collection/folders/0/releases`. Only the fields the check reads. */
export interface DiscogsCollectionRelease {
    id: number;
    instance_id: number;
    date_added: string;
    /** The user's own fields on this copy; `field_id` 1 is the media condition, 2 the sleeve condition. */
    notes?: { field_id: number; value: string }[];
    basic_information: {
        id: number;
        title: string;
        /** 0 when the release has no master. */
        master_id?: number;
        year: number;
        thumb?: string;
        artists?: { name: string }[];
        genres?: string[];
        styles?: string[];
        labels?: { name: string; catno: string }[];
        formats?: { name: string; descriptions?: string[] }[];
    };
}

export interface DiscogsCollectionPage {
    pagination: { page: number; pages: number; items: number };
    releases: DiscogsCollectionRelease[];
}

// ===== User wantlist =====

/** One entry of `/users/{username}/wants`. Only the fields the wantlist keeps. */
export interface DiscogsWantEntry {
    id: number;
    date_added: string;
    basic_information: {
        id: number;
        /** 0 or missing when the release has no master. */
        master_id?: number;
        title: string;
        year: number;
        thumb?: string;
        cover_image?: string;
        artists?: { name: string }[];
        labels?: { name: string; catno: string }[];
        formats?: { name: string; descriptions?: string[] }[];
        genres?: string[];
        styles?: string[];
    };
}

export interface DiscogsWantsPage {
    pagination: { page: number; pages: number; items: number };
    wants: DiscogsWantEntry[];
}
