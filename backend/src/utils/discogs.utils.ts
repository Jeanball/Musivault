/**
 * Discogs API utilities
 * Shared helpers for authentication, rate limiting, and error handling
 */

import axios, { AxiosError } from 'axios';
import { Response } from 'express';
import { logger } from '../config/logger.config';

// ===== Constants =====

export const DISCOGS_BASE_URL = 'https://api.discogs.com';
export const DISCOGS_HEADERS = { 'User-Agent': 'Musivault/1.0' };
export const RATE_LIMIT_MS = 1100;
/** How long to wait after Discogs answers 429, and how many times to try again before giving up. */
export const RATE_LIMIT_RETRY_MS = 30_000;
export const MAX_RATE_LIMIT_RETRIES = 3;

// ===== Pressings and formats =====

/** Tags, long or abbreviated, of pressings that were not sold as records of their own. */
export const NOT_A_RETAIL_PRESSING = [
    'promo', 'promotional', 'sampler', 'smplr', 'test pressing', 'test press', 'tp', 'w/lbl', 'misprint',
    'unofficial', 'unofficial release'
];

/** Whether Discogs format tags mark a promo, test pressing, white label, misprint or unofficial release. */
export function isNotRetailPressing(tags: string[] | undefined): boolean {
    return !!tags?.some(tag => NOT_A_RETAIL_PRESSING.includes(tag.trim().toLowerCase()));
}

/**
 * Whether a search hit is a promo, test pressing, unofficial release or the like that the row did not ask for.
 * Such a pressing is deliberate, so it is named by a release ID or catalogue number, or by the row's Format
 * (`Vinyl, Promo`), and is never guessed from a title and an artist.
 */
export function isUnaskedPressing(tags: string[] | undefined, wanted: string | undefined): boolean {
    const asked = new Set(wantedFormatTags(wanted));
    return !!tags?.some(tag => {
        const name = tag.trim().toLowerCase();
        return NOT_A_RETAIL_PRESSING.includes(name) && !asked.has(name);
    });
}

/** Spellings a CSV may use for the tags Discogs uses. */
const FORMAT_ALIASES: Record<string, string> = {
    vinyle: 'vinyl', records: 'vinyl', 'compact disc': 'cd', 'compact-disc': 'cd'
};

/** The format names a CSV cell asks for (`Vinyl, 7"` asks for two), as Discogs tags them, lower case. */
export function wantedFormatTags(wanted: string | undefined): string[] {
    return (wanted ?? '').split(',').map(part => part.trim().toLowerCase()).filter(Boolean)
        .map(part => FORMAT_ALIASES[part] ?? part);
}

/**
 * Whether Discogs format tags (`['Vinyl', 'LP', 'Album']`) satisfy the format a CSV row names (`Vinyl`, `CD`,
 * `7"`, `Vinyl, 12"`): every name asked for must be among the tags. A row naming no format, or tags that are
 * not known, are no evidence either way and return `undefined`.
 */
export function formatFits(wanted: string | undefined, tags: string[] | undefined): boolean | undefined {
    const asked = wantedFormatTags(wanted);
    if (!asked.length || !tags?.length) return undefined;
    const have = new Set(tags.map(tag => tag.trim().toLowerCase()));
    return asked.every(name => have.has(name));
}

// ===== Authentication =====

export interface DiscogsAuthParams {
    key: string;
    secret: string;
}

/**
 * Get Discogs API authentication parameters from environment
 * @throws Error if credentials are not configured
 */
export function getAuthParams(): DiscogsAuthParams {
    const key = process.env.DISCOGS_KEY;
    const secret = process.env.DISCOGS_SECRET;

    if (!key || !secret) {
        throw new Error('Discogs API credentials not configured');
    }

    return { key, secret };
}

/**
 * Check if Discogs credentials are available (non-throwing version)
 */
export function hasCredentials(): boolean {
    return !!(process.env.DISCOGS_KEY && process.env.DISCOGS_SECRET);
}

/**
 * Check if a Discogs Personal Access Token is configured
 * Required for marketplace endpoints (price_suggestions)
 */
export function hasPAT(): boolean {
    return !!process.env.DISCOGS_PAT;
}

// ===== Rate Limiting =====

/**
 * Delay execution for rate limiting
 */
export const delay = (ms: number): Promise<void> =>
    new Promise(resolve => setTimeout(resolve, ms));

/**
 * Run a Discogs request, and when Discogs throttles it (429) wait and try again, up to
 * `MAX_RATE_LIMIT_RETRIES` times. Any other error, or a 429 that outlasts the retries, is thrown.
 * For long background jobs, where waiting half a minute beats failing a record; the limit is shared
 * by every user and task on the server's IP, so a busy moment is normal.
 */
export async function withRateLimitRetry<T>(
    request: () => Promise<T>,
    { context, waitMs = RATE_LIMIT_RETRY_MS }: { context: string; waitMs?: number }
): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await request();
        } catch (error) {
            const throttled = axios.isAxiosError(error) && error.response?.status === 429;
            if (!throttled || attempt >= MAX_RATE_LIMIT_RETRIES) throw error;
            logger.warn({ context, attempt }, '[Discogs] Rate limited by Discogs, waiting before retrying');
            await delay(waitMs);
        }
    }
}

// ===== API Request Wrapper =====

/**
 * Make a request to the Discogs API with authentication and proper headers.
 * Auth is the instance key/secret by default, the instance `DISCOGS_PAT` with
 * `useTokenAuth`, or a personal token passed as `token` (which wins).
 */
export async function discogsRequest<T>(
    endpoint: string,
    params: Record<string, string | number | boolean | undefined> = {},
    options: { useTokenAuth?: boolean; applyRateLimit?: boolean; token?: string } = {}
): Promise<T> {
    const { useTokenAuth = false, applyRateLimit = false, token } = options;

    if (applyRateLimit) {
        await delay(RATE_LIMIT_MS);
    }

    const url = endpoint.startsWith('http') ? endpoint : `${DISCOGS_BASE_URL}${endpoint}`;

    if (useTokenAuth || token) {
        // Token auth (required for marketplace/price_suggestions and a user's own
        // collection). An explicit `token` is a user's own; otherwise the instance PAT.
        const pat = token ?? process.env.DISCOGS_PAT;
        if (!pat) {
            throw new Error('Discogs Personal Access Token (DISCOGS_PAT) not configured');
        }
        const response = await axios.get<T>(url, {
            headers: {
                ...DISCOGS_HEADERS,
                'Authorization': `Discogs token=${pat}`
            },
            params
        });
        return response.data;
    } else {
        // Key/secret auth (default)
        const auth = getAuthParams();
        const response = await axios.get<T>(url, {
            headers: DISCOGS_HEADERS,
            params: { ...params, key: auth.key, secret: auth.secret }
        });
        return response.data;
    }
}

// ===== Error Handling =====

/**
 * Standard error handler for Discogs API errors in controllers.
 *
 * The log level matches what actually happened: being throttled or asking for
 * something that doesn't exist are expected outcomes, not application errors, so
 * they are logged as one readable line instead of an axios stack dump. Only
 * genuine failures are logged at error level with the full error attached.
 */
export function handleDiscogsError(
    error: unknown,
    res: Response,
    context: string
): void {
    if (axios.isAxiosError(error)) {
        const axiosError = error as AxiosError;
        const status = axiosError.response?.status;
        const url = axiosError.config?.url;

        if (status === 429) {
            logger.warn(
                { status, url },
                `Discogs rate limit reached (429) while ${context} — request rejected`
            );
            res.status(429).json({
                message: 'Too many requests! Please wait about 30 seconds before trying again.'
            });
            return;
        }

        if (status === 404) {
            logger.info({ status, url }, `Not found on Discogs while ${context}`);
            res.status(404).json({ message: 'Not found on Discogs.' });
            return;
        }
    }

    logger.error({ err: error }, `Error ${context}`);

    if (error instanceof Error && error.message.includes('not configured')) {
        res.status(500).json({ message: 'Server configuration error.' });
        return;
    }

    res.status(500).json({ message: 'Operation failed.' });
}

// ===== String Helpers =====

/**
 * Clean album title by removing artist prefix
 * Discogs search results return titles as "Artist - Album Title".
 * Only use this on /database/search titles: /releases/:id titles have no
 * artist prefix and may themselves contain " - ".
 */
export function cleanAlbumTitle(title: string): string {
    const separator = ' - ';
    const separatorIndex = title.indexOf(separator);
    if (separatorIndex !== -1) {
        return title.substring(separatorIndex + separator.length).trim();
    }
    return title;
}

/**
 * Remove Discogs disambiguation suffixes from every name in a joined artist credit
 * Example: "Bane (2), Grade (2), Unrestrained" -> "Bane, Grade, Unrestrained"
 */
export function stripArtistSuffixes(artist: string): string {
    return artist.replace(/\s\(\d+\)(?=,|$)/g, '');
}

/**
 * Normalize a string for comparison: lowercase, remove special chars, normalize spaces
 */
export function normalizeString(str: string): string {
    return str
        .toLowerCase()
        .replace(/[^\w\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Calculate similarity between two strings (0-1 score)
 * Uses word overlap percentage
 */
export function calculateSimilarity(str1: string, str2: string): number {
    const norm1 = normalizeString(str1);
    const norm2 = normalizeString(str2);

    if (norm1 === norm2) return 1;
    if (!norm1 || !norm2) return 0;

    const words1 = norm1.split(' ');
    const words2Set = new Set(norm2.split(' '));

    let matches = 0;
    for (const word of words1) {
        if (words2Set.has(word)) matches++;
    }

    return matches / words1.length;
}

/**
 * Check if artist name matches (handles variations like "Artist (2)")
 */
export function artistMatches(searchArtist: string, resultArtist: string): boolean {
    const normSearch = normalizeString(searchArtist);
    const normResult = normalizeString(resultArtist.replace(/\(\d+\)/g, ''));

    return normResult.includes(normSearch) ||
        normSearch.includes(normResult) ||
        calculateSimilarity(normSearch, normResult) >= 0.8;
}

/**
 * Whether a result's artist is exactly the searched one, ignoring case, punctuation and Discogs' "(2)" suffix.
 * `artistMatches` also accepts "The Australian Pink Floyd Show" for "Pink Floyd"; this tells them apart.
 */
export function artistEquals(searchArtist: string, resultArtist: string): boolean {
    return normalizeString(searchArtist) === normalizeString(resultArtist.replace(/\(\d+\)/g, ''));
}

// ===== Collection fields =====

const GRADE_CODES = new Set(['M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P']);
const SLEEVE_ONLY = new Map([['generic', 'Generic'], ['not graded', 'Not Graded'], ['no cover', 'No Cover']]);

/**
 * Musivault's condition code for a value of the user's Discogs "Media Condition" or "Sleeve Condition"
 * field: "Near Mint (NM or M-)" -> `NM`, "Very Good Plus (VG+)" -> `VG+`. With `sleeve`, the sleeve-only
 * values "Generic", "Not Graded" and "No Cover" are kept too. Returns undefined for an empty or unknown value.
 */
export function parseDiscogsCondition(value: string | undefined, { sleeve = false } = {}): string | undefined {
    if (!value) return undefined;
    const code = /\(([^)]+)\)/.exec(value)?.[1].split(' ')[0];
    if (code && GRADE_CODES.has(code)) return code;
    return sleeve ? SLEEVE_ONLY.get(value.trim().toLowerCase()) : undefined;
}
