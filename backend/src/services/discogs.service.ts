/**
 * Discogs Service
 * Centralized service for all Discogs API interactions
 */

import axios from 'axios';
import {
    DiscogsSearchResultExtended,
    DiscogsMasterDetailsResponse,
    DiscogsMasterVersionsResponse,
    DiscogsVersion,
    DiscogsReleaseResponse,
    DiscogsLabelResponse,
    CleanedLabelInfo,
    DiscogsArtistResponse,
    DiscogsArtistRelease,
    DiscogsArtistReleasesResponse,
    DiscogsMasterSearchResponse,
    ArtistReleaseCategory,
    CleanedSearchResult,
    CleanedReleaseDetails,
    CleanedMasterVersions,
    CleanedArtistReleases,
    FoundAlbumInfo,
    MarketplaceStats,
    ReleaseAlbumFields,
    DiscogsFormat
} from '../types/discogs.types';
import { getPriceTTLHours, isPriceFallbackEnabled } from '../utils/price.utils';
import {
    DISCOGS_BASE_URL,
    DISCOGS_HEADERS,
    RATE_LIMIT_MS,
    getAuthParams,
    hasCredentials,
    hasPAT,
    delay,
    discogsRequest,
    cleanAlbumTitle,
    stripArtistSuffixes,
    normalizeString,
    calculateSimilarity,
    artistMatches,
    artistEquals,
    withRateLimitRetry,
    formatFits,
    isNotRetailPressing,
    isUnaskedPressing,
    wantedFormatTags
} from '../utils/discogs.utils';
import { logger } from '../config/logger.config';
import type { IAlbum } from '../models/Album';

// ===== Search Functions (for Controller) =====

/**
 * Keeps the pressing details Discogs returns with every search hit so a result
 * can be judged in the list instead of only on its own page.
 */
function pressingDetails(item: DiscogsSearchResultExtended) {
    return {
        format: item.format || [],
        label: item.label?.[0] || '',
        country: item.country || '',
        catno: item.catno || '',
        // Lets a release hit be recognised as a pressing of an album in the collection.
        master_id: item.master_id || undefined
    };
}

/**
 * Search for albums - combines masters and orphan releases
 */
export async function searchAlbums(query: string): Promise<CleanedSearchResult[]> {
    const auth = getAuthParams();
    const searchUrl = `${DISCOGS_BASE_URL}/database/search`;

    // Run both searches in parallel
    const [mastersResponse, releasesResponse] = await Promise.all([
        axios.get<{ results: DiscogsSearchResultExtended[] }>(searchUrl, {
            params: { q: query, type: 'master', key: auth.key, secret: auth.secret },
            headers: DISCOGS_HEADERS
        }),
        axios.get<{ results: DiscogsSearchResultExtended[] }>(searchUrl, {
            params: { q: query, type: 'release', key: auth.key, secret: auth.secret },
            headers: DISCOGS_HEADERS
        })
    ]);

    const masters = mastersResponse.data.results || [];
    const releases = releasesResponse.data.results || [];

    // Create set of master IDs
    const masterIds = new Set(masters.map(m => m.id));

    // Filter orphan releases (no master or master not in our results)
    const orphanReleases = releases.filter(r => !r.master_id || !masterIds.has(r.master_id));

    // Combine: masters first, then orphan releases
    return [
        ...masters.map(item => ({
            id: item.id,
            title: item.title,
            year: item.year,
            thumb: item.thumb,
            type: 'master' as const,
            ...pressingDetails(item)
        })),
        ...orphanReleases.map(item => ({
            id: item.id,
            title: item.title,
            year: item.year,
            thumb: item.thumb,
            type: 'release' as const,
            ...pressingDetails(item)
        }))
    ];
}

/**
 * Search for artists
 */
export async function searchArtists(query: string): Promise<{ id: number; name: string; thumb: string }[]> {
    const response = await discogsRequest<{ results: { id: number; title: string; thumb: string }[] }>(
        '/database/search',
        { q: query, type: 'artist' }
    );

    return response.results.map(item => ({
        id: item.id,
        name: item.title,
        thumb: item.thumb
    }));
}

/**
 * Search by barcode (UPC/EAN)
 */
export async function searchByBarcode(barcode: string): Promise<CleanedSearchResult[]> {
    const response = await discogsRequest<{ results: DiscogsSearchResultExtended[] }>(
        '/database/search',
        { barcode, type: 'release' }
    );

    return (response.results || []).map(item => ({
        id: item.id,
        title: item.title,
        year: item.year,
        thumb: item.thumb,
        type: 'release' as const,
        ...pressingDetails(item)
    }));
}

/**
 * Lookup by reference (Discogs ID or Catalog Number)
 * @param reference - The reference value to search
 * @param type - 'discogsId' for release ID lookup, 'catno' for catalog number search
 */
export async function lookupByReference(
    reference: string,
    type: 'discogsId' | 'catno' = 'discogsId'
): Promise<CleanedSearchResult[]> {
    const trimmed = reference.trim();

    if (type === 'discogsId') {
        // Lookup by Discogs Release ID
        const result = await fetchByReleaseId(trimmed);
        if (result) {
            return [{
                id: result.discogsId,
                title: `${result.artist} - ${result.title}`,
                year: result.year || '',
                thumb: result.thumb,
                type: 'release' as const
            }];
        }
        return [];
    } else {
        // Search by Catalog Number - may return multiple results
        const auth = getAuthParams();

        if (!hasCredentials()) {
            return [];
        }

        try {
            await delay(RATE_LIMIT_MS);

            const response = await axios.get<{ results: DiscogsSearchResultExtended[] }>(
                `${DISCOGS_BASE_URL}/database/search`,
                {
                    headers: DISCOGS_HEADERS,
                    params: {
                        key: auth.key,
                        secret: auth.secret,
                        catno: trimmed,
                        type: 'release'
                    }
                }
            );

            return (response.data.results || []).map(item => ({
                id: item.id,
                title: item.title,
                year: item.year,
                thumb: item.thumb,
                type: 'release' as const,
                ...pressingDetails(item)
            }));
        } catch (err) {
            logger.warn({ err }, '[Discogs] Catalog number lookup error');
            return [];
        }
    }
}

// ===== Detail Functions (for Controller) =====

/**
 * Release details change rarely, and browsing a master asks for several of them at once (and again on every
 * Back), against the 60 requests a minute Discogs allows the whole server. Kept for an hour, so a release looked
 * at again costs no request; the size is capped so a long-running server doesn't grow without bound.
 */
const RELEASE_CACHE_TTL_MS = 60 * 60 * 1000;
const RELEASE_CACHE_MAX_ENTRIES = 500;
const releaseCache = new Map<string, { release: Promise<CleanedReleaseDetails>; expiresAt: number }>();

/**
 * Get release details by ID. Answers from a one-hour cache when it can; a request already under way is shared,
 * and a failed one is not kept, so the next call asks Discogs again.
 */
export function getReleaseDetails(releaseId: string): Promise<CleanedReleaseDetails> {
    const cached = releaseCache.get(releaseId);
    if (cached && cached.expiresAt > Date.now()) return cached.release;

    const release = fetchReleaseDetails(releaseId);
    releaseCache.delete(releaseId);
    releaseCache.set(releaseId, { release, expiresAt: Date.now() + RELEASE_CACHE_TTL_MS });
    if (releaseCache.size > RELEASE_CACHE_MAX_ENTRIES) {
        const oldest = releaseCache.keys().next().value;
        if (oldest !== undefined) releaseCache.delete(oldest);
    }
    release.catch(() => {
        if (releaseCache.get(releaseId)?.release === release) releaseCache.delete(releaseId);
    });
    return release;
}

async function fetchReleaseDetails(releaseId: string): Promise<CleanedReleaseDetails> {
    const data = await discogsRequest<DiscogsReleaseResponse>(
        `/releases/${releaseId}`,
        {},
        { useTokenAuth: true }
    );

    return {
        discogsId: data.id,
        master_id: data.master_id,
        title: data.title,
        artist: data.artists?.map(a => a.name).join(', ') || 'Unknown artist',
        year: data.year,
        country: data.country || '',
        released: data.released || '',
        cover_image: data.images?.find(img => img.type === 'primary')?.uri || data.images?.[0]?.uri || '',
        genres: data.genres || [],
        styles: data.styles || [],
        availableFormats: data.formats?.map(f => ({
            name: f.name,
            descriptions: f.descriptions || [],
            text: f.text || ''
        })) || [],
        tracklist: data.tracklist?.map(t => ({
            position: t.position,
            title: t.title,
            duration: t.duration || '',
            artist: t.artists?.map(a => a.name).join(', ') || ''
        })) || [],
        labels: data.labels?.map(l => ({
            discogsId: l.id,
            name: l.name,
            catno: l.catno || ''
        })) || []
    };
}

// ===== Labels =====

/**
 * A label's name and website change once in a lifetime, so the cache lasts a month:
 * in practice the process restarts (deploy) long before an entry expires. The TTL is
 * only there so a label that moves its domain eventually gets picked up.
 */
const LABEL_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const labelCache = new Map<string, { info: CleanedLabelInfo | null; expiresAt: number }>();

/**
 * Hosts that are not the label's own website. Discogs stores socials, shops and
 * wikis in the same `urls` array, so we push them down instead of linking them
 * as "the official site".
 */
const NON_OFFICIAL_URL_HOSTS = [
    'facebook.com', 'twitter.com', 'x.com', 'instagram.com', 'youtube.com',
    'soundcloud.com', 'bandcamp.com', 'discogs.com', 'wikipedia.org',
    'myspace.com', 'last.fm', 'spotify.com', 'linktr.ee', 'tiktok.com',
    'apple.com', 'amazon.com', 'ebay.com', 'mixcloud.com', 'vk.com',
    'flickr.com', 'vimeo.com', 'residentadvisor.net', 'ra.co', 'juno.co.uk',
    // Wayback snapshots of a dead label site: still worth listing, but calling one
    // "the official site" would send people to a frozen copy of a defunct page.
    'archive.org', 'web.archive.org'
];

function isOfficialSite(url: string): boolean {
    try {
        const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
        return !NON_OFFICIAL_URL_HOSTS.some(h => host === h || host.endsWith(`.${h}`));
    } catch {
        return false;
    }
}

function cleanLabelInfo(data: DiscogsLabelResponse): CleanedLabelInfo {
    const urls = (data.urls || []).filter(u => /^https?:\/\//i.test(u));

    return {
        discogsId: data.id,
        name: data.name,
        profile: data.profile || '',
        officialUrl: urls.find(isOfficialSite) || '',
        urls,
        discogsUrl: data.uri || `https://www.discogs.com/label/${data.id}`,
        image: data.images?.find(img => img.type === 'primary')?.uri || data.images?.[0]?.uri || ''
    };
}

/**
 * Fetch a label by its Discogs id. Returns null when the label is unknown.
 */
export async function getLabelDetails(labelId: string | number): Promise<CleanedLabelInfo | null> {
    const cacheKey = `id:${labelId}`;
    const cached = labelCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.info;

    try {
        const data = await discogsRequest<DiscogsLabelResponse>(`/labels/${labelId}`);
        const info = cleanLabelInfo(data);
        labelCache.set(cacheKey, { info, expiresAt: Date.now() + LABEL_CACHE_TTL_MS });
        return info;
    } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
            labelCache.set(cacheKey, { info: null, expiresAt: Date.now() + LABEL_CACHE_TTL_MS });
            return null;
        }
        throw err;
    }
}

/**
 * Resolve a label from its name only. Used for albums saved before we started
 * storing the Discogs label id.
 */
export async function getLabelByName(name: string): Promise<CleanedLabelInfo | null> {
    const cacheKey = `name:${normalizeString(name)}`;
    const cached = labelCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.info;

    const auth = getAuthParams();
    const response = await axios.get<{ results: { id: number; title: string }[] }>(
        `${DISCOGS_BASE_URL}/database/search`,
        {
            headers: DISCOGS_HEADERS,
            params: { key: auth.key, secret: auth.secret, q: name, type: 'label', per_page: 5 }
        }
    );

    const results = response.data.results || [];
    const normalized = normalizeString(name);
    const match = results.find(r => normalizeString(r.title) === normalized) || results[0];

    const info = match ? await getLabelDetails(match.id) : null;
    labelCache.set(cacheKey, { info, expiresAt: Date.now() + LABEL_CACHE_TTL_MS });
    return info;
}

const VERSIONS_PER_PAGE = 100;
// Discogs allows 60 requests/min: fetch pages by small batches instead of all at once
const VERSIONS_PAGE_CONCURRENCY = 5;
const VERSIONS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const versionsCache = new Map<string, { versions: DiscogsVersion[]; expiresAt: number }>();

async function fetchVersionsPage(masterId: string, page: number): Promise<DiscogsMasterVersionsResponse> {
    const auth = getAuthParams();
    const { data } = await axios.get<DiscogsMasterVersionsResponse>(
        `${DISCOGS_BASE_URL}/masters/${masterId}/versions`,
        {
            headers: DISCOGS_HEADERS,
            params: { key: auth.key, secret: auth.secret, page, per_page: VERSIONS_PER_PAGE }
        }
    );
    return data;
}

/**
 * Get every version of a master, following Discogs pagination to the last page
 */
async function fetchAllVersions(masterId: string): Promise<DiscogsVersion[]> {
    const cached = versionsCache.get(masterId);
    if (cached && cached.expiresAt > Date.now()) return cached.versions;

    const first = await fetchVersionsPage(masterId, 1);
    const totalPages = first.pagination?.pages || 1;

    const remaining = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
    const versions = [...(first.versions || [])];

    for (let i = 0; i < remaining.length; i += VERSIONS_PAGE_CONCURRENCY) {
        const batch = remaining.slice(i, i + VERSIONS_PAGE_CONCURRENCY);
        const pages = await Promise.all(batch.map(page => fetchVersionsPage(masterId, page)));
        pages.forEach(page => versions.push(...(page.versions || [])));
    }

    versionsCache.set(masterId, { versions, expiresAt: Date.now() + VERSIONS_CACHE_TTL_MS });
    return versions;
}

/**
 * Get master versions with format filtering and counts.
 * `masterTitle` is the master's title as Discogs has it: /masters/:id titles carry no artist prefix and may
 * contain " - " themselves, so they must not be split. The artist comes separately, as `masterArtist`.
 */
export async function getMasterVersions(masterId: string): Promise<CleanedMasterVersions> {
    const auth = getAuthParams();

    // Fetch details and versions in parallel
    const [detailsResponse, versions] = await Promise.all([
        axios.get<DiscogsMasterDetailsResponse>(`${DISCOGS_BASE_URL}/masters/${masterId}`, {
            headers: DISCOGS_HEADERS,
            params: { key: auth.key, secret: auth.secret }
        }),
        fetchAllVersions(masterId)
    ]);

    // Filter out digital-only versions
    const physicalVersions = versions.filter(version => {
        const formats = version.major_formats || [];
        const hasPhysical = formats.some((f: string) =>
            ['Vinyl', 'CD', 'Cassette', 'Box Set', 'All Media'].includes(f)
        );
        const isFileOnly = formats.includes('File') && !hasPhysical;
        return !isFileOnly;
    });

    // Calculate format counts
    const formatCounts: { [key: string]: number } = { CD: 0, Vinyl: 0, Cassette: 0 };
    physicalVersions.forEach(version => {
        if (version.major_formats.includes('Vinyl')) formatCounts.Vinyl++;
        if (version.major_formats.includes('CD')) formatCounts.CD++;
        if (version.major_formats.includes('Cassette')) formatCounts.Cassette++;
    });

    // Calculate country counts
    const countryCounts: { [key: string]: number } = {};
    physicalVersions.forEach(version => {
        const country = version.country || 'Unknown';
        countryCounts[country] = (countryCounts[country] || 0) + 1;
    });

    return {
        masterTitle: detailsResponse.data.title,
        masterArtist: stripArtistSuffixes((detailsResponse.data.artists ?? []).map(a => a.name).join(', ')),
        coverImage: detailsResponse.data.images?.[0]?.uri || '',
        main_release: detailsResponse.data.main_release,
        formatCounts,
        countryCounts,
        versions: physicalVersions.map(v => ({
            id: v.id,
            title: v.title,
            format: v.format,
            label: v.label,
            country: v.country,
            released: v.released,
            catno: v.catno || '',
            majorFormat: v.major_formats?.[0] || 'N/A'
        }))
    };
}

const ARTIST_PAGE_CONCURRENCY = 5;
const ARTIST_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** Holds the discography unsorted: sorting is cheap and belongs to the request. */
const artistCache = new Map<string, { data: CleanedArtistReleases; expiresAt: number }>();

async function fetchArtistReleasesPage(artistId: string, page: number): Promise<DiscogsArtistReleasesResponse> {
    const auth = getAuthParams();
    const { data } = await axios.get<DiscogsArtistReleasesResponse>(
        `${DISCOGS_BASE_URL}/artists/${artistId}/releases`,
        {
            params: { key: auth.key, secret: auth.secret, per_page: 100, page, sort: 'year', sort_order: 'desc' },
            headers: DISCOGS_HEADERS
        }
    );
    return data;
}

/** Every release credited to an artist, following Discogs pagination. */
async function fetchAllArtistReleases(artistId: string): Promise<DiscogsArtistRelease[]> {
    const first = await fetchArtistReleasesPage(artistId, 1);
    const totalPages = first.pagination?.pages || 1;

    const remaining = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);
    const releases = [...(first.releases || [])];

    for (let i = 0; i < remaining.length; i += ARTIST_PAGE_CONCURRENCY) {
        const batch = remaining.slice(i, i + ARTIST_PAGE_CONCURRENCY);
        const pages = await Promise.all(batch.map(page => fetchArtistReleasesPage(artistId, page)));
        pages.forEach(page => releases.push(...(page.releases || [])));
    }

    return releases;
}

/**
 * Masters credited to an artist, optionally narrowed to one format. Far
 * cheaper than the artist endpoint, and the only place a master's format is
 * exposed.
 */
async function searchMasters(artistName: string, format?: string): Promise<DiscogsSearchResultExtended[]> {
    const auth = getAuthParams();
    const results: DiscogsSearchResultExtended[] = [];

    const search = async (page: number) => {
        const { data } = await axios.get<DiscogsMasterSearchResponse>(`${DISCOGS_BASE_URL}/database/search`, {
            params: { key: auth.key, secret: auth.secret, type: 'master', artist: artistName, per_page: 100, page, format },
            headers: DISCOGS_HEADERS
        });
        results.push(...(data.results || []));
        return data.pagination?.pages || 1;
    };

    const totalPages = await search(1);
    const remaining = Array.from({ length: totalPages - 1 }, (_, i) => i + 2);

    for (let i = 0; i < remaining.length; i += ARTIST_PAGE_CONCURRENCY) {
        await Promise.all(remaining.slice(i, i + ARTIST_PAGE_CONCURRENCY).map(search));
    }

    return results;
}

/** A vinyl (or flexi) size as Discogs tags it: 7", 10", 12", and the odd 5", 8" or 9". */
const SIZE_TAG = /^\d+(½)?"$/;

const sizeOf = (formats: string[]): string => formats.map(f => f.trim()).find(f => SIZE_TAG.test(f)) ?? '';

/** Formats describing a complete record. */
const ALBUM_FORMAT_KEYWORDS = ['album', 'ep', 'lp', 'mini-album', 'compilation', 'box set'];

/**
 * `album` is shown on the artist's page; `other` only behind "Show all releases". An album is a complete record
 * (see `ALBUM_FORMAT_KEYWORDS`), or any official record with a size, so that 7\"s and splits don't depend on a
 * contributor having tagged them "EP" (#88). CD singles, cassettes and demos stay `other`.
 *
 * A master's tags describe its main release only: a single whose main release is the CD stays `other`.
 */
function categorizeRelease(formats: string[]): ArtistReleaseCategory {
    // An unknown format stays visible: hiding a real album is worse than showing a single
    if (formats.length === 0) return 'album';
    const tags = formats.map(f => f.trim().toLowerCase());
    if (tags.some(t => ALBUM_FORMAT_KEYWORDS.includes(t))) return 'album';
    const isRetailVinyl = tags.some(t => SIZE_TAG.test(t)) && !isNotRetailPressing(tags);
    return isRetailVinyl ? 'album' : 'other';
}

/**
 * Discogs indexes several masters for the same record: the canonical one, badly
 * entered duplicates and 2-in-1 packs. They have different ids, so only the
 * title tells them apart. Search ranks the canonical master first, hence the
 * first hit wins. A record of another size is not a duplicate: a 7" often shares
 * its title with the LP, and would otherwise be listed nowhere.
 */
function dedupeByTitle<T extends { title: string; category: ArtistReleaseCategory; formats: string[] }>(albums: T[]): T[] {
    const seen = new Set<string>();
    return albums.filter(album => {
        const key = `${album.category}|${sizeOf(album.formats)}|${album.title.toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/**
 * The whole discography, unsorted and cached. The artist endpoint is the only
 * trustworthy source of master ids: a master search by artist name also returns
 * badly entered duplicates and homonyms, whose pages then load empty. The
 * search is kept here purely as a format lookup table.
 */
async function fetchArtistDiscography(artistId: string): Promise<CleanedArtistReleases> {
    const cached = artistCache.get(artistId);
    if (cached && cached.expiresAt > Date.now()) return cached.data;

    const auth = getAuthParams();

    const [artistResponse, releases] = await Promise.all([
        axios.get<DiscogsArtistResponse>(`${DISCOGS_BASE_URL}/artists/${artistId}`, {
            params: { key: auth.key, secret: auth.secret },
            headers: DISCOGS_HEADERS
        }),
        fetchAllArtistReleases(artistId)
    ]);

    const masterFormats = new Map<number, string[]>();
    (await searchMasters(artistResponse.data.name)).forEach(result => {
        if (result.format?.length) masterFormats.set(result.id, result.format);
    });

    const albums = releases
        .filter(r => {
            if (r.role !== 'Main' || (r.type !== 'master' && r.type !== 'release')) {
                return false;
            }
            const format = r.format?.toLowerCase() || '';
            const isFileOnly = format === 'file' || (format.includes('file') && !format.match(/vinyl|cd|cassette|lp|box set/i));
            return !isFileOnly;
        })
        .map(r => {
            const formats = r.type === 'master'
                ? masterFormats.get(r.id) || []
                : (r.format || '').split(',').map(f => f.trim());
            return {
                id: r.type === 'master' ? r.id : (r.main_release || r.id),
                title: r.title,
                year: r.year || 0,
                thumb: r.thumb,
                type: r.type as 'master' | 'release',
                category: categorizeRelease(formats),
                formats
            };
        });

    const uniqueAlbums = dedupeByTitle(albums);

    const data: CleanedArtistReleases = {
        artist: {
            id: artistId,
            name: artistResponse.data.name,
            image: artistResponse.data.images?.[0]?.uri || ''
        },
        albums: uniqueAlbums
    };

    artistCache.set(artistId, { data, expiresAt: Date.now() + ARTIST_CACHE_TTL_MS });
    return data;
}

/**
 * Get an artist's discography, every credit included and categorised. The
 * caller decides what to show: splitting the fetch per scope only meant
 * crawling twice.
 */
export async function getArtistReleases(
    artistId: string,
    sort: string = 'year',
    order: string = 'desc'
): Promise<CleanedArtistReleases> {
    const { artist, albums } = await fetchArtistDiscography(artistId);

    const sortedAlbums = [...albums].sort((a, b) => {
        const comparison = sort === 'title'
            ? a.title.localeCompare(b.title)
            : a.year - b.year;
        return order === 'asc' ? comparison : -comparison;
    });

    return { artist, albums: sortedAlbums };
}

// ===== Import Functions (for CSV Import Service) =====

/** What a hit gains for being the format the row names. */
const FORMAT_FIT_BONUS = 25;
/** A hit below this title, artist and year score is not the album asked for, whatever its format. */
const MIN_MATCH_SCORE = 30;
/** The artist is the one searched, or only contains its name ("The Australian Pink Floyd Show" for "Pink Floyd"). */
const ARTIST_EXACT_SCORE = 30;
const ARTIST_PARTIAL_SCORE = 20;
/**
 * Hits this close to the best title, artist and year score compete on format and pressing. Smaller than the gap
 * between an exact and a partial artist, so a tribute act in the right format never beats the real band.
 */
const FORMAT_CONTEST_MARGIN = 5;

/** How well a hit's title, artist and year match the row. */
function matchScore(result: DiscogsSearchResultExtended, searchArtist: string, searchTitle: string, searchYear?: string): number {
    let score = 0;

    const cleanedTitle = cleanAlbumTitle(result.title || '');
    const titleSim = calculateSimilarity(searchTitle, cleanedTitle);
    score += titleSim * 50;

    const titlePrefix = result.title?.split(' - ')[0] || '';
    if (artistEquals(searchArtist, titlePrefix)) {
        score += ARTIST_EXACT_SCORE;
    } else if (artistMatches(searchArtist, titlePrefix)) {
        score += ARTIST_PARTIAL_SCORE;
    }

    if (searchYear && result.year?.toString() === searchYear.trim()) {
        score += 20;
    }

    return score;
}

/**
 * Hits best first. A hit's `format` tags (`Vinyl`, `LP`…) decide between hits that match the row equally well, so a
 * row naming a format prefers a release of it. A promo, test pressing, unofficial release or the like is left out
 * unless the row names it: such a pressing is deliberate and is picked by a release ID or catalogue number, not
 * guessed from a title and an artist, so a row that only a promo matches finds nothing. `match` is the title, artist
 * and year score alone, which is what a caller compares with `MIN_MATCH_SCORE`; `fits` is undefined when the row or
 * the hit names no format. `keepPromos` is for a catalogue-number search, where the number itself names the pressing.
 */
function rankHits(
    results: DiscogsSearchResultExtended[],
    searchArtist: string,
    searchTitle: string,
    searchYear?: string,
    wantedFormat?: string,
    { keepPromos = false } = {}
) {
    const matches = results
        .filter(result => keepPromos || !isUnaskedPressing(result.format, wantedFormat))
        .map(result => ({ result, match: matchScore(result, searchArtist, searchTitle, searchYear) }));
    const top = Math.max(...matches.map(m => m.match));
    return matches
        .map(({ result, match }) => {
            const fits = formatFits(wantedFormat, result.format);
            // Only hits that match the row about as well as the best one compete on format, so a different
            // album in the right format never beats the right album in another one.
            const contender = match >= top - FORMAT_CONTEST_MARGIN;
            const score = contender && fits ? match + FORMAT_FIT_BONUS : match;
            return { result, match, score, fits };
        })
        // Equal scores: a regular pressing before a promo (only reachable with `keepPromos`), then Discogs' order
        .sort((a, b) => b.score - a.score || Number(isNotRetailPressing(a.result.format)) - Number(isNotRetailPressing(b.result.format)));
}

/**
 * Search for album by artist and title (for CSV import).
 *
 * `wantedFormat` is the format the row names (`Vinyl`, `CD`, `7"`…). Masters are tried first and the master's
 * main release is taken, as long as the master is of that format (a master's tags describe its main release).
 * When it is another format (a DVD, a CD for a vinyl row), the releases are searched once, filtered by the
 * format, and a release that fits wins; with none, the master's main release is kept, as without a format.
 * A row naming no format behaves as before. A promo, test pressing or unofficial release is never guessed: it is
 * left out unless the row's format names it (`Vinyl, Promo`).
 */
export async function searchByArtistAlbum(
    artist: string,
    title: string,
    year?: string,
    wantedFormat?: string
): Promise<FoundAlbumInfo | null> {
    logger.debug(`[Discogs] Searching for: "${artist}" - "${title}" (year: ${year || 'N/A'}, format: ${wantedFormat || 'N/A'})`);

    if (!hasCredentials()) {
        logger.error('[Discogs] DISCOGS_KEY or DISCOGS_SECRET not set');
        return null;
    }

    const auth = getAuthParams();
    const authParams = { key: auth.key, secret: auth.secret, artist, release_title: title };

    // Try masters first
    const master = await searchMastersInternal(authParams, artist, title, year, wantedFormat);
    if (master && master.fits !== false) {
        return fetchMainRelease(master.hit, authParams, artist, master.cleanedTitle);
    }
    if (master) {
        logger.debug(`[Discogs] Master ${master.hit.id} is not ${wantedFormat}: looking for a release of that format`);
    }

    // Releases: the fallback when there is no master, or when the master is another format
    const wantedTag = wantedFormatTags(wantedFormat)[0];
    const release = await searchReleasesInternal(
        { key: auth.key, secret: auth.secret, q: `${artist} ${title}`, ...(master && wantedTag ? { format: wantedTag } : {}) },
        artist, title, year, wantedFormat
    );
    if (release && (release.fits === true || !master)) return release.found;

    if (master) return fetchMainRelease(master.hit, authParams, artist, master.cleanedTitle);

    logger.debug('[Discogs] No results found');
    return null;
}

/** The best master for a row, not yet resolved to a release. `fits` is whether it is the format asked for, if known. */
async function searchMastersInternal(
    authParams: Record<string, string>,
    searchArtist: string,
    searchTitle: string,
    year?: string,
    wantedFormat?: string
): Promise<{ hit: DiscogsSearchResultExtended; cleanedTitle: string; fits: boolean | undefined } | null> {
    try {
        logger.debug('[Discogs] Trying masters...');
        await delay(RATE_LIMIT_MS);

        const response = await axios.get<{ results: DiscogsSearchResultExtended[] }>(`${DISCOGS_BASE_URL}/database/search`, {
            headers: DISCOGS_HEADERS,
            params: { ...authParams, type: 'master' }
        });

        const results = response.data.results || [];
        logger.debug(`[Discogs] Found ${results.length} masters`);

        if (!results.length) return null;

        const best = rankHits(results, searchArtist, searchTitle, year, wantedFormat)[0];

        if (!best || best.match < MIN_MATCH_SCORE) {
            logger.debug(`[Discogs] ${best ? `Best match score ${best.match} too low` : 'No regular pressing found'}, skipping`);
            return null;
        }

        const cleanedTitle = cleanAlbumTitle(best.result.title);
        logger.debug(`[Discogs] Selected master: ${best.result.title} -> ${cleanedTitle} (ID: ${best.result.id}, Score: ${best.score}, format fits: ${best.fits})`);

        return { hit: best.result, cleanedTitle, fits: best.fits };
    } catch (err) {
        logger.warn({ err }, '[Discogs] Master search error');
        return null;
    }
}

async function fetchMainRelease(
    master: Pick<DiscogsSearchResultExtended, 'id' | 'year' | 'thumb' | 'cover_image'>,
    authParams: Record<string, string>,
    artist: string,
    cleanedTitle: string
): Promise<FoundAlbumInfo> {
    try {
        await delay(RATE_LIMIT_MS);
        const response = await axios.get<{ main_release: number; images?: { uri: string }[] }>(
            `${DISCOGS_BASE_URL}/masters/${master.id}`,
            { headers: DISCOGS_HEADERS, params: { key: authParams.key, secret: authParams.secret } }
        );

        const mainReleaseId = response.data.main_release;
        const coverImage = response.data.images?.[0]?.uri || master.cover_image || master.thumb || '';

        logger.debug(`[Discogs] Got main_release ID: ${mainReleaseId}`);
        return {
            discogsId: mainReleaseId,
            title: cleanedTitle,
            artist,
            year: master.year?.toString() || '',
            thumb: master.thumb || '',
            cover_image: coverImage
        };
    } catch (err) {
        logger.warn({ err }, '[Discogs] Failed to get main_release, falling back to master ID');
        return {
            discogsId: master.id,
            title: cleanedTitle,
            artist,
            year: master.year?.toString() || '',
            thumb: master.thumb || '',
            cover_image: master.cover_image || master.thumb || ''
        };
    }
}

async function searchReleasesInternal(
    authParams: Record<string, string>,
    searchArtist: string,
    searchTitle: string,
    year?: string,
    wantedFormat?: string
): Promise<{ found: FoundAlbumInfo; fits: boolean | undefined } | null> {
    try {
        logger.debug('[Discogs] Trying releases...');
        await delay(RATE_LIMIT_MS);

        const response = await axios.get<{ results: DiscogsSearchResultExtended[] }>(`${DISCOGS_BASE_URL}/database/search`, {
            headers: DISCOGS_HEADERS,
            params: { ...authParams, type: 'release' }
        });

        const results = response.data.results || [];
        logger.debug(`[Discogs] Found ${results.length} releases`);

        if (!results.length) return null;

        const best = rankHits(results, searchArtist, searchTitle, year, wantedFormat)[0];

        if (!best || best.match < MIN_MATCH_SCORE) {
            logger.debug(`[Discogs] ${best ? `Best match score ${best.match} too low` : 'No regular pressing found'}, skipping`);
            return null;
        }

        const r = best.result;
        const cleanedTitle = cleanAlbumTitle(r.title);
        logger.debug(`[Discogs] Selected release: ${r.title} -> ${cleanedTitle} (ID: ${r.id}, Score: ${best.score}, format fits: ${best.fits})`);

        return {
            found: {
                discogsId: r.id,
                title: cleanedTitle,
                artist: searchArtist,
                year: r.year?.toString() || '',
                thumb: r.thumb || '',
                cover_image: r.cover_image || r.thumb || ''
            },
            fits: best.fits
        };
    } catch (err) {
        logger.warn({ err }, '[Discogs] Release search error');
        return null;
    }
}

/**
 * Map the album fields of a full release, so every path that saves an album stores the same data
 */
export function mapReleaseToAlbumFields(
    release: Pick<DiscogsReleaseResponse, 'master_id' | 'genres' | 'styles' | 'tracklist' | 'labels'>
): ReleaseAlbumFields {
    return {
        masterId: release.master_id || undefined,
        genres: release.genres || [],
        styles: release.styles || [],
        tracklist: release.tracklist?.map(t => ({
            position: t.position || '',
            title: t.title || '',
            duration: t.duration || '',
            artist: t.artists?.map(a => a.name).join(', ') || ''
        })) || [],
        labels: release.labels?.map(l => ({
            name: l.name || '',
            catno: l.catno || '',
            discogsId: l.id
        })) || []
    };
}

/** The album fields a release provides, each falling back to the album's current value when Discogs has none. */
export interface AlbumUpdate extends ReleaseAlbumFields {
    title: string;
    artist: string;
    year: string;
    cover_image: string;
    thumb: string;
}

/**
 * Album fields from a full release, for rematching or refreshing an album.
 * `current` supplies the value to keep wherever the release has nothing (artist, year, images, styles).
 */
export function mapReleaseToAlbumUpdate(
    release: DiscogsReleaseResponse,
    current: Pick<IAlbum, 'artist' | 'year' | 'cover_image' | 'thumb' | 'genres' | 'styles'>
): AlbumUpdate {
    const releaseFields = mapReleaseToAlbumFields(release);
    return {
        masterId: releaseFields.masterId,
        title: release.title,
        artist: stripArtistSuffixes(release.artists?.map(a => a.name).join(', ') || current.artist),
        year: release.year?.toString() || current.year,
        cover_image: release.images?.find(img => img.type === 'primary')?.uri
            || release.images?.[0]?.uri
            || current.cover_image,
        thumb: release.images?.[0]?.uri150 || current.thumb,
        genres: release.genres ? releaseFields.genres : current.genres,
        styles: release.styles ? releaseFields.styles : current.styles,
        tracklist: releaseFields.tracklist,
        labels: releaseFields.labels
    };
}

/**
 * Fetch release by ID (for CSV import and the Discogs sync).
 * Returns null when the release isn't found or the call fails, whatever the reason; with
 * `retryOnRateLimit`, a throttled call (429) is retried after a wait first, for long background jobs.
 */
export async function fetchByReleaseId(
    releaseId: string | number,
    { retryOnRateLimit = false }: { retryOnRateLimit?: boolean } = {}
): Promise<FoundAlbumInfo | null> {
    logger.debug(`[Discogs] Direct lookup for release ID: ${releaseId}`);

    if (!hasCredentials()) {
        logger.error('[Discogs] DISCOGS_KEY or DISCOGS_SECRET not set');
        return null;
    }

    try {
        await delay(RATE_LIMIT_MS);
        const auth = getAuthParams();

        const request = () => axios.get<{
            id: number;
            title: string;
            artists: { name: string }[];
            year: number;
            thumb: string;
            images?: { uri: string }[];
            formats?: DiscogsFormat[];
        } & Pick<DiscogsReleaseResponse, 'master_id' | 'genres' | 'styles' | 'tracklist' | 'labels'>>(`${DISCOGS_BASE_URL}/releases/${releaseId}`, {
            headers: DISCOGS_HEADERS,
            params: { key: auth.key, secret: auth.secret }
        });
        const response = retryOnRateLimit
            ? await withRateLimitRetry(request, { context: `release ${releaseId}` })
            : await request();

        const data = response.data;
        const artist = data.artists?.map(a => a.name).join(', ') || 'Unknown Artist';
        const title = data.title;
        const coverImage = data.images?.[0]?.uri || data.thumb || '';

        let format: 'Vinyl' | 'CD' | undefined;
        if (data.formats?.length) {
            const formatNames = data.formats.map(f => f.name.toLowerCase());
            if (formatNames.some(f => f.includes('vinyl') || f.includes('lp') || f.includes('12"') || f.includes('7"'))) {
                format = 'Vinyl';
            } else if (formatNames.some(f => f.includes('cd'))) {
                format = 'CD';
            }
        }

        logger.debug(`[Discogs] Found release: ${artist} - ${title} (ID: ${data.id}, Format: ${format || 'unknown'})`);

        return {
            discogsId: data.id,
            title,
            artist,
            year: data.year?.toString() || '',
            thumb: data.thumb || '',
            cover_image: coverImage,
            format,
            formats: data.formats,
            ...mapReleaseToAlbumFields(data)
        };
    } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
            logger.debug(`[Discogs] Release ID ${releaseId} not found`);
        } else {
            logger.warn({ err }, '[Discogs] Fetch by release ID error');
        }
        return null;
    }
}

/**
 * Search by catalog number (for CSV import). With an artist and title the hits are ranked as in
 * `searchByArtistAlbum`: among equal matches the row's `wantedFormat` wins. The number names the pressing, so a
 * promo or unofficial release with that number is kept, after a regular pressing of it.
 */
export async function searchByCatalogNumber(
    catalogNumber: string,
    artist?: string,
    title?: string,
    wantedFormat?: string
): Promise<FoundAlbumInfo | null> {
    logger.debug(`[Discogs] Searching by catalog number: ${catalogNumber}`);

    if (!hasCredentials()) {
        logger.error('[Discogs] DISCOGS_KEY or DISCOGS_SECRET not set');
        return null;
    }

    try {
        await delay(RATE_LIMIT_MS);
        const auth = getAuthParams();

        const params: Record<string, string> = {
            key: auth.key,
            secret: auth.secret,
            catno: catalogNumber,
            type: 'release'
        };

        if (artist) {
            params.artist = artist;
        }

        const response = await axios.get<{ results: DiscogsSearchResultExtended[] }>(`${DISCOGS_BASE_URL}/database/search`, {
            headers: DISCOGS_HEADERS,
            params
        });

        const results = response.data.results || [];
        logger.debug(`[Discogs] Found ${results.length} results for catalog number ${catalogNumber}`);

        if (!results.length) return null;

        if (artist && title) {
            const ranked = rankHits(results, artist, title, undefined, wantedFormat, { keepPromos: true })[0];
            if (!ranked) return null;
            const best = ranked.result;
            const cleanedTitle = cleanAlbumTitle(best.title);
            logger.debug(`[Discogs] Selected: ${best.title} (ID: ${best.id}, Score: ${ranked.score}, format fits: ${ranked.fits})`);

            return {
                discogsId: best.id,
                title: cleanedTitle,
                artist,
                year: best.year?.toString() || '',
                thumb: best.thumb || '',
                cover_image: best.cover_image || best.thumb || ''
            };
        }

        const first = results[0];
        const cleanedTitle = cleanAlbumTitle(first.title);
        const titleParts = first.title.split(' - ');
        const artistName = titleParts.length > 1 ? titleParts[0].replace(/\(\d+\)/g, '').trim() : 'Unknown Artist';

        logger.debug(`[Discogs] Selected first result: ${first.title} (ID: ${first.id})`);

        return {
            discogsId: first.id,
            title: cleanedTitle,
            artist: artistName,
            year: first.year?.toString() || '',
            thumb: first.thumb || '',
            cover_image: first.cover_image || first.thumb || ''
        };
    } catch (err) {
        logger.warn({ err }, '[Discogs] Catalog number search error');
        return null;
    }
}

// ===== Marketplace / Pricing =====

/**
 * Prices move, so this cache only exists to stop the same release being priced
 * twice in a row: once when the add modal opens, once when the add is confirmed.
 * It follows the same freshness rule as the prices stored on collection items.
 * A missing suggestion expires sooner, so an absence never sticks for a week.
 */
const priceCache = new Map<number, { stats: MarketplaceStats | null; expiresAt: number }>();
const NO_PRICE_CACHE_TTL_MS = 60 * 60 * 1000;

/** Shape of `/marketplace/stats/{release_id}`; only the fields the fallback needs. */
interface MarketplaceStatsResponse {
    num_for_sale?: number;
    lowest_price?: { value: number; currency: string } | null;
    blocked_from_sale?: boolean;
}

/**
 * Last-resort value when seller price suggestions are unavailable: the cheapest
 * current marketplace listing. Deliberately requested without the user's PAT
 * (instance key/secret only), because that quote is in USD instead of the
 * seller's configured currency. The same amount is used for every condition
 * grade; it is a market floor, not a grade-specific suggestion.
 */
async function getLowestPriceStats(
    releaseId: number,
    retryOnRateLimit: boolean
): Promise<MarketplaceStats | null> {
    await delay(RATE_LIMIT_MS);

    const request = () => discogsRequest<MarketplaceStatsResponse>(
        `/marketplace/stats/${releaseId}`
    );
    const stats = retryOnRateLimit
        ? await withRateLimitRetry(request, { context: `marketplace stats of release ${releaseId}` })
        : await request();

    if (stats?.blocked_from_sale) return null;
    const lowest = stats?.lowest_price;
    if (!lowest || !(lowest.value > 0) || (stats.num_for_sale ?? 0) <= 0) return null;

    const price = lowest.value;
    return {
        mint: price,
        nearMint: price,
        veryGoodPlus: price,
        veryGood: price,
        goodPlus: price,
        good: price,
        fair: price,
        poor: price,
        // Prices are stored in USD everywhere in Musivault; the unauthenticated
        // stats endpoint quotes USD, so ignore any other currency label here.
        currency: 'USD',
    };
}

function cachePriceSuggestions(releaseId: number, stats: MarketplaceStats | null): MarketplaceStats | null {
    const ttlMs = stats ? getPriceTTLHours() * 60 * 60 * 1000 : NO_PRICE_CACHE_TTL_MS;
    priceCache.set(releaseId, { stats, expiresAt: Date.now() + ttlMs });
    return stats;
}

/**
 * Get price suggestions per condition grade for a release
 * Requires DISCOGS_PAT (Personal Access Token)
 * The user must have a Discogs seller account for this to work
 * Pass forceRefresh for the explicit sync paths, which must hit Discogs.
 * Returns null when there is no data or the call fails; with `retryOnRateLimit` a throttled call (429)
 * is retried after a wait first, for long background jobs.
 */
export async function getMarketplaceStats(
    releaseId: number,
    { forceRefresh = false, retryOnRateLimit = false }: { forceRefresh?: boolean; retryOnRateLimit?: boolean } = {}
): Promise<MarketplaceStats | null> {
    const fallbackEnabled = isPriceFallbackEnabled();
    const hasToken = hasPAT();

    if (!hasToken && !fallbackEnabled) {
        return null;
    }

    const cached = priceCache.get(releaseId);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) return cached.stats;

    let fallbackReason: string | null = null;

    if (hasToken) {
        try {
            await delay(RATE_LIMIT_MS);

            const request = () => discogsRequest<Record<string, { value: number; currency: string }>>(
                `/marketplace/price_suggestions/${releaseId}`,
                {},
                { useTokenAuth: true }
            );
            const suggestions = retryOnRateLimit
                ? await withRateLimitRetry(request, { context: `price of release ${releaseId}` })
                : await request();

            // If empty response, no data available
            if (!suggestions || Object.keys(suggestions).length === 0) {
                fallbackReason = 'empty price suggestions';
            } else {
                const currency = Object.values(suggestions)[0]?.currency || 'USD';

                return cachePriceSuggestions(releaseId, {
                    mint: suggestions['Mint (M)']?.value ?? null,
                    nearMint: suggestions['Near Mint (NM or M-)']?.value ?? null,
                    veryGoodPlus: suggestions['Very Good Plus (VG+)']?.value ?? null,
                    veryGood: suggestions['Very Good (VG)']?.value ?? null,
                    goodPlus: suggestions['Good Plus (G+)']?.value ?? null,
                    good: suggestions['Good (G)']?.value ?? null,
                    fair: suggestions['Fair (F)']?.value ?? null,
                    poor: suggestions['Poor (P)']?.value ?? null,
                    currency,
                });
            }
        } catch (err) {
            logger.warn({ err }, `[Discogs] Price suggestions error for release ${releaseId}`);
            const status = axios.isAxiosError(err) ? err.response?.status : undefined;
            fallbackReason = status === 404
                ? 'price suggestions unavailable (404)'
                : 'price suggestions request failed';
        }
    } else {
        fallbackReason = 'no DISCOGS_PAT configured';
    }

    if (fallbackEnabled && fallbackReason) {
        try {
            const fallback = await getLowestPriceStats(releaseId, retryOnRateLimit);
            if (fallback) {
                logger.info(
                    { reason: fallbackReason, price: fallback.veryGoodPlus, currency: fallback.currency },
                    `[Discogs] Using marketplace lowest-price fallback for release ${releaseId}`
                );
                return cachePriceSuggestions(releaseId, fallback);
            }
            logger.warn(
                { reason: fallbackReason },
                `[Discogs] Marketplace stats fallback found no listing for release ${releaseId}`
            );
        } catch (err) {
            logger.warn({ err }, `[Discogs] Marketplace stats fallback error for release ${releaseId}`);
        }
        // Remember the miss briefly so a systematic failure is not retried for
        // every album during one sync.
        return cachePriceSuggestions(releaseId, null);
    }

    return null;
}

// ===== Export for CSV Import Service =====

export const discogsService = {
    searchByArtistAlbum,
    fetchByReleaseId,
    searchByCatalogNumber,
    getMarketplaceStats
};
