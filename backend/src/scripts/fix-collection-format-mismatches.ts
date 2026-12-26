/**
 * Automatically rematch format-mismatched collection items for a SINGLE user so
 * their linked Discogs release matches their stored Musivault format (source of truth).
 *
 * Requires `--user=<username|email>` (never touches other users' items) and runs in
 * dry-run mode unless `--apply` is explicitly passed.
 *
 * Usage:
 *   # Inside Docker (production image strips npm, so invoke node directly):
 *   docker exec -u nodejs musivault-backend node dist/scripts/fix-collection-format-mismatches.js --user=<username>
 *   docker exec -u nodejs musivault-backend node dist/scripts/fix-collection-format-mismatches.js --user=<username> --apply
 *
 *   # Locally from backend/:
 *   npx ts-node src/scripts/fix-collection-format-mismatches.ts --user=<username>
 *   npm run fix-collection-format-mismatches -- --user=<username> --apply
 */

import dotenv from 'dotenv';
import mongoose from 'mongoose';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import User from '../models/User';
import Album, { IAlbum } from '../models/Album';
import CollectionItem, { ICollectionItem } from '../models/CollectionItem';
import { COVERS_DIR } from '../config/uploads.config';
import { logger } from '../config/logger.config';
import {
    DISCOGS_BASE_URL,
    DISCOGS_HEADERS,
    MAX_RATE_LIMIT_RETRIES,
    RATE_LIMIT_RETRY_MS,
    artistEquals,
    artistMatches,
    calculateSimilarity,
    cleanAlbumTitle,
    delay,
    hasCredentials,
    hasPAT,
    isNotRetailPressing,
    stripArtistSuffixes,
} from '../utils/discogs.utils';
import { buildPriceCache } from '../utils/price.utils';
import { getMarketplaceStats, mapReleaseToAlbumUpdate } from '../services/discogs.service';
import { upsertAlbumFromDiscogs } from '../services/import.service';
import { recordReleasePriceSnapshot } from '../services/releasePriceSnapshot.service';
import { clearItemNotifications } from '../services/notifications.service';
import type {
    DiscogsFormat,
    DiscogsMasterVersionsResponse,
    DiscogsReleaseResponse,
    DiscogsSearchResultExtended,
    DiscogsVersion,
} from '../types/discogs.types';

// Load backend/.env and repo-root/.env when running locally (Docker injects env vars directly).
for (const envPath of [
    path.join(__dirname, '../../.env'),
    path.join(__dirname, '../../../.env'),
]) {
    if (fs.existsSync(envPath)) {
        dotenv.config({ path: envPath });
    }
}

const DEFAULT_DELAY_MS = 1200;
const MAX_MASTER_VERSION_PAGES = 3;
const MIN_SEARCH_MATCH_SCORE = 50;
const REPORTS_DIR = path.join(__dirname, '../../logs/audits');

export type IssueStatus = 'mismatch' | 'unknown' | 'error';

const ALL_ISSUE_STATUSES: readonly IssueStatus[] = ['mismatch', 'unknown', 'error'];

export interface CliOptions {
    user: string | null;
    apply: boolean;
    format: string | null;
    statuses: IssueStatus[];
    includeIgnored: boolean;
    limit: number | null;
    delayMs: number;
    skipPrices: boolean;
    keepOverrides: boolean;
    report: string | null;
    help: boolean;
}

export interface DiscogsVersionWithStats extends DiscogsVersion {
    stats?: {
        community?: {
            in_collection?: number;
        };
    };
}

interface DiscogsMasterVersionsWithStatsResponse extends Omit<DiscogsMasterVersionsResponse, 'versions'> {
    versions: DiscogsVersionWithStats[];
}

interface Candidate {
    id: number;
    score: number;
    label: string;
    source: 'master_versions' | 'search';
}

interface ReportEntry {
    itemId: string;
    artist?: string;
    title?: string;
    targetFormat?: string;
    oldDiscogsId?: number;
    oldDetectedFormat?: string;
    masterId?: number | null;
    newDiscogsId?: number;
    newDiscogsTitle?: string;
    newDiscogsFormat?: string;
    matchSource?: 'master_versions' | 'search' | 'already_matches';
    locallyModified?: boolean;
    action: 'rematched' | 'would_rematch' | 'already_matched' | 'skipped_duplicate' | 'not_found' | 'error';
    reason?: string;
}

type PopulatedCollectionItem = Omit<ICollectionItem, 'album'> & {
    album: IAlbum | null;
};

export function parseArgs(argv: string[]): CliOptions {
    const args: CliOptions = {
        user: null,
        apply: false,
        format: null,
        statuses: [...ALL_ISSUE_STATUSES],
        includeIgnored: false,
        limit: null,
        delayMs: DEFAULT_DELAY_MS,
        skipPrices: false,
        keepOverrides: false,
        report: null,
        help: false,
    };

    for (const raw of argv) {
        if (raw === '--help' || raw === '-h') {
            args.help = true;
        } else if (raw === '--apply') {
            args.apply = true;
        } else if (raw === '--dry-run') {
            args.apply = false;
        } else if (raw === '--include-ignored') {
            args.includeIgnored = true;
        } else if (raw === '--skip-prices') {
            args.skipPrices = true;
        } else if (raw === '--keep-overrides') {
            args.keepOverrides = true;
        } else if (raw.startsWith('--user=')) {
            args.user = raw.slice('--user='.length).trim() || null;
        } else if (raw.startsWith('--format=')) {
            args.format = raw.slice('--format='.length).trim() || null;
        } else if (raw.startsWith('--status=')) {
            const value = raw.slice('--status='.length).trim().toLowerCase();
            if (value === 'all') {
                args.statuses = [...ALL_ISSUE_STATUSES];
            } else {
                const parts = value.split(',').map(p => p.trim()).filter(Boolean);
                const invalid = parts.filter(p => !(ALL_ISSUE_STATUSES as readonly string[]).includes(p));
                if (parts.length === 0 || invalid.length > 0) {
                    throw new Error(`Invalid --status value: ${raw} (expected all or comma-separated mismatch,unknown,error)`);
                }
                args.statuses = Array.from(new Set(parts)) as IssueStatus[];
            }
        } else if (raw.startsWith('--limit=')) {
            const parsed = Number.parseInt(raw.slice('--limit='.length), 10);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                throw new Error(`Invalid --limit value: ${raw}`);
            }
            args.limit = parsed;
        } else if (raw.startsWith('--delay-ms=')) {
            const parsed = Number.parseInt(raw.slice('--delay-ms='.length), 10);
            if (!Number.isFinite(parsed) || parsed < 250) {
                throw new Error(`Invalid --delay-ms value (must be >= 250): ${raw}`);
            }
            args.delayMs = parsed;
        } else if (raw.startsWith('--report=')) {
            args.report = raw.slice('--report='.length).trim() || null;
        } else {
            throw new Error(`Unknown argument: ${raw}. Use --help for usage.`);
        }
    }

    return args;
}

function printHelp(): void {
    console.log(`Usage:
  node dist/scripts/fix-collection-format-mismatches.js --user=<username|email> [options]

Options:
  --user=<username|email>   Required. Only process this user's mismatched items.
  --apply                   Write changes to MongoDB (omit for dry-run).
  --format=<CD|Vinyl|...>   Only process items whose Musivault format normalizes to this value.
  --status=<list>           Issue statuses to process: all (default: mismatch,unknown,error) or comma-separated subset.
  --include-ignored         Also process items whose format alert was ignored.
  --limit=<N>               Process at most N items.
  --delay-ms=<ms>           Minimum delay between Discogs requests (default: ${DEFAULT_DELAY_MS}).
  --skip-prices             Skip price suggestions fetch (clears stale priceCache to null).
  --keep-overrides          Keep existing albumOverrides / locallyModified on items.
  --report=<path>           Custom JSON report path (default: logs/audits/format-fix-<user>-<ts>.json).
  --help                    Show this help message.`);
}

/** Mirrors verify-collection-formats.ts so classifications match 1-to-1. */
export function normalizeStoredFormat(input?: string | null): string {
    const value = (input || '').toLowerCase().trim();
    if (value.includes('vinyl') || value.includes('lp') || value.includes('12"') || value.includes('7"')) return 'Vinyl';
    if (value.includes('cd') || value.includes('compact disc') || value.includes('cdr')) return 'CD';
    if (value.includes('cassette')) return 'Cassette';
    return (input || 'Unknown').trim() || 'Unknown';
}

/**
 * Mirrors verify-collection-formats.ts exactly (priority: Vinyl > CD > Cassette).
 * A Vinyl+CD bundle classifies as Vinyl, so a candidate chosen for a CD item must
 * classify as CD here or it would remain a mismatch.
 */
export function detectDiscogsFormat(formats?: { name?: string; descriptions?: string[] }[]): string {
    if (!formats?.length) return 'Unknown';

    const formatNames = formats
        .map(format => format.name?.toLowerCase().trim())
        .filter((name): name is string => Boolean(name));

    if (formatNames.some(name => name.includes('vinyl') || name.includes('lp') || name.includes('12"') || name.includes('7"'))) {
        return 'Vinyl';
    }

    if (formatNames.some(name => name.includes('cd') || name.includes('compact disc') || name.includes('cdr'))) {
        return 'CD';
    }

    if (formatNames.some(name => name.includes('cassette'))) {
        return 'Cassette';
    }

    return 'Unknown';
}

export function hasConflictingHigherPriorityFormat(formats: string[] | undefined, targetFormat: string): boolean {
    const lower = (formats || []).map(f => f.toLowerCase().trim());
    const hasVinyl = lower.some(n => n.includes('vinyl') || n.includes('lp') || n.includes('12"') || n.includes('7"'));
    const hasCD = lower.some(n => n.includes('cd') || n.includes('compact disc') || n.includes('cdr'));

    if (targetFormat === 'CD' && hasVinyl) return true;
    if (targetFormat === 'Cassette' && (hasVinyl || hasCD)) return true;
    return false;
}

export function scoreMasterVersion(
    version: DiscogsVersionWithStats,
    targetFormat: string,
    storedYear?: string
): number {
    const majorFormats = version.major_formats || [];
    const formatTokens = (version.format || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    const lowerTokens = formatTokens.map(t => t.toLowerCase());

    if (hasConflictingHigherPriorityFormat(majorFormats, targetFormat)) {
        return -10_000;
    }

    let score = 0;

    // Prefer pure target format (avoid multi-format bundles like CD+DVD when a regular CD exists).
    const normalizedMajors = majorFormats.map(f => normalizeStoredFormat(f));
    const isPure = normalizedMajors.length > 0 && normalizedMajors.every(f => f === targetFormat);
    if (isPure) score += 1000;
    else if (normalizedMajors.includes(targetFormat)) score += 600;

    // Strongly prefer retail pressings over promos / unofficials / test pressings.
    if (!isNotRetailPressing(formatTokens)) {
        score += 500;
    }

    // For CD, prefer pressed CD over CDr.
    if (targetFormat === 'CD') {
        const isCdr = lowerTokens.includes('cdr') || majorFormats.some(f => f.toLowerCase() === 'cdr');
        if (!isCdr) score += 120;
    }

    // Prefer Album over Single / Box Set.
    if (lowerTokens.includes('album') || lowerTokens.includes('lp')) score += 60;
    if (lowerTokens.includes('single') || lowerTokens.includes('maxi-single')) score -= 40;
    if (lowerTokens.includes('box set')) score -= 25;

    // Prefer matching release year if known.
    const yearStr = (storedYear || '').trim();
    const releasedStr = (version.released || '').trim();
    if (yearStr && releasedStr.startsWith(yearStr)) {
        score += 40;
    }

    // Community popularity tie-breaker so canonical pressings beat obscure variants.
    const inCollection = Number(version.stats?.community?.in_collection || 0);
    if (inCollection > 0) {
        score += Math.min(Math.log10(inCollection + 1) * 20, 80);
    }

    return score;
}

export function scoreSearchHit(
    hit: DiscogsSearchResultExtended,
    artist: string,
    title: string,
    year: string | undefined,
    targetFormat: string
): number {
    const tags = hit.format || [];
    if (isNotRetailPressing(tags)) return -10_000;
    if (hasConflictingHigherPriorityFormat(tags, targetFormat)) return -10_000;

    const cleanedTitle = cleanAlbumTitle(hit.title || '');
    const titleSim = calculateSimilarity(title, cleanedTitle);

    const titlePrefix = (hit.title || '').split(' - ')[0] || '';
    let artistScore = 0;
    if (artistEquals(artist, titlePrefix)) artistScore = 30;
    else if (artistMatches(artist, titlePrefix)) artistScore = 20;

    let matchScore = titleSim * 50 + artistScore;
    if (year && String(hit.year || '').trim() === year.trim()) {
        matchScore += 20;
    }

    if (matchScore < MIN_SEARCH_MATCH_SCORE) return -10_000;

    const lowerTags = tags.map(t => t.toLowerCase().trim());
    const hasTarget = lowerTags.some(t => normalizeStoredFormat(t) === targetFormat);
    if (!hasTarget) return -10_000;

    let bonus = 0;
    if (targetFormat === 'CD' && !lowerTags.includes('cdr')) bonus += 10;
    if (lowerTags.includes('album') || lowerTags.includes('lp')) bonus += 5;

    return matchScore + bonus;
}

export function buildUpdatedFormat(
    existingFormat: { name?: string; descriptions?: string[]; text?: string } | undefined,
    releaseFormats: DiscogsFormat[] | undefined,
    targetFormat: string
): { name: string; descriptions: string[]; text: string } {
    const matched = releaseFormats?.find(f => detectDiscogsFormat([f]) === targetFormat)
        || releaseFormats?.[0];

    const descriptions = Array.isArray(matched?.descriptions) ? [...matched.descriptions] : [];
    // If Discogs names the format "CDr" while the item stays under "CD", keep "CDr" in descriptions.
    if (
        matched?.name
        && matched.name.toLowerCase() !== targetFormat.toLowerCase()
        && !descriptions.some(d => d.toLowerCase() === matched.name.toLowerCase())
    ) {
        descriptions.unshift(matched.name);
    }

    return {
        name: existingFormat?.name || targetFormat,
        descriptions,
        text: matched?.text || '',
    };
}

// ===== Discogs Client with Rate-Limit Handling =====

let lastRequestAt = 0;

async function discogsGet<T>(
    endpoint: string,
    params: Record<string, string | number | undefined> = {},
    delayMs: number = DEFAULT_DELAY_MS
): Promise<T> {
    const url = endpoint.startsWith('http') ? endpoint : `${DISCOGS_BASE_URL}${endpoint}`;
    const headers: Record<string, string> = { ...DISCOGS_HEADERS };
    const queryParams: Record<string, string | number | undefined> = { ...params };

    if (hasCredentials()) {
        queryParams.key = process.env.DISCOGS_KEY;
        queryParams.secret = process.env.DISCOGS_SECRET;
    } else if (hasPAT()) {
        headers.Authorization = `Discogs token=${process.env.DISCOGS_PAT}`;
    } else {
        throw new Error('Discogs credentials missing: set DISCOGS_KEY + DISCOGS_SECRET (or DISCOGS_PAT)');
    }

    for (let attempt = 0; ; attempt++) {
        const elapsed = Date.now() - lastRequestAt;
        if (elapsed < delayMs) {
            await delay(delayMs - elapsed);
        }
        lastRequestAt = Date.now();

        try {
            const response = await axios.get<T>(url, {
                headers,
                params: queryParams,
                timeout: 20_000,
            });

            const remainingHeader = response.headers?.['x-discogs-ratelimit-remaining'];
            const remaining = Number.parseInt(String(remainingHeader ?? ''), 10);
            if (Number.isFinite(remaining) && remaining <= 5) {
                logger.info({ remaining }, 'Discogs rate limit nearly reached, pausing 8s');
                await delay(8000);
            }

            return response.data;
        } catch (err) {
            const status = axios.isAxiosError(err) ? err.response?.status : undefined;
            if (status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
                const retryAfterHeader = axios.isAxiosError(err) ? err.response?.headers?.['retry-after'] : undefined;
                const retryAfterSec = Number.parseInt(String(retryAfterHeader ?? ''), 10);
                const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
                    ? (retryAfterSec + 2) * 1000
                    : RATE_LIMIT_RETRY_MS;
                logger.warn({ endpoint, attempt: attempt + 1, waitMs }, 'Discogs 429 rate limit, waiting before retry');
                await delay(waitMs);
                continue;
            }
            if ((status === 500 || status === 502 || status === 503 || status === 504) && attempt < 2) {
                logger.warn({ endpoint, status, attempt: attempt + 1 }, 'Discogs transient error, retrying in 5s');
                await delay(5000);
                continue;
            }
            throw err;
        }
    }
}

async function findCandidatesFromMaster(
    masterId: number,
    targetFormat: string,
    currentDiscogsId: number,
    storedYear: string | undefined,
    delayMs: number
): Promise<Candidate[]> {
    const versions: DiscogsVersionWithStats[] = [];

    for (let page = 1; page <= MAX_MASTER_VERSION_PAGES; page++) {
        let data: DiscogsMasterVersionsWithStatsResponse;
        try {
            data = await discogsGet<DiscogsMasterVersionsWithStatsResponse>(
                `/masters/${masterId}/versions`,
                {
                    format: targetFormat,
                    per_page: 100,
                    page,
                },
                delayMs
            );
        } catch (err) {
            if (axios.isAxiosError(err) && err.response?.status === 404) return [];
            throw err;
        }

        const pageVersions = data.versions || [];
        versions.push(...pageVersions);

        const hasCleanCandidate = versions.some(
            v => v.id !== currentDiscogsId && scoreMasterVersion(v, targetFormat, storedYear) >= 1500
        );
        const totalPages = data.pagination?.pages || 1;
        if (hasCleanCandidate || page >= totalPages) break;
    }

    return versions
        .filter(v => v.id && v.id !== currentDiscogsId)
        .map(v => ({
            id: v.id,
            score: scoreMasterVersion(v, targetFormat, storedYear),
            label: `${v.title || ''} (${v.format || ''}, ${v.country || '?'}, ${v.released || '?'})`,
            source: 'master_versions' as const,
        }))
        .filter(c => c.score > -5000)
        .sort((a, b) => b.score - a.score)
        .slice(0, 6);
}

async function findCandidatesFromSearch(
    artist: string,
    title: string,
    year: string | undefined,
    targetFormat: string,
    currentDiscogsId: number,
    delayMs: number
): Promise<Candidate[]> {
    const cleanArtist = stripArtistSuffixes(artist);
    const queries: Record<string, string | number>[] = [
        { type: 'release', artist: cleanArtist, release_title: title, format: targetFormat, per_page: 25 },
        { type: 'release', q: `${cleanArtist} ${title}`, format: targetFormat, per_page: 25 },
    ];

    for (const params of queries) {
        const data = await discogsGet<{ results?: DiscogsSearchResultExtended[] }>(
            '/database/search',
            params,
            delayMs
        );
        const results = data.results || [];
        const ranked = results
            .filter(r => r.id && r.id !== currentDiscogsId)
            .map(r => ({
                id: r.id,
                score: scoreSearchHit(r, cleanArtist, title, year, targetFormat),
                label: `${r.title || ''} (${(r.format || []).join(', ')}, ${r.country || '?'}, ${r.year || '?'})`,
                source: 'search' as const,
            }))
            .filter(c => c.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 5);

        if (ranked.length > 0) return ranked;
    }

    return [];
}

async function removeStoredCover(coverPath: string | null | undefined): Promise<void> {
    if (!coverPath || !coverPath.startsWith('/uploads/covers/')) return;
    try {
        await fs.promises.unlink(path.join(COVERS_DIR, path.basename(coverPath)));
    } catch {
        // Best-effort cleanup
    }
}

function ensureReportsDir(reportPath: string): void {
    const dir = path.dirname(reportPath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

async function run(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        printHelp();
        return;
    }

    if (!args.user) {
        logger.error('Error: --user=<username|email> is required (safety guard: only one user at a time).');
        printHelp();
        process.exit(1);
    }

    if (!hasCredentials() && !hasPAT()) {
        throw new Error('Discogs credentials missing: set DISCOGS_KEY + DISCOGS_SECRET (or DISCOGS_PAT).');
    }

    const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/musivault';
    await mongoose.connect(mongoUri);
    logger.info(`Connected to MongoDB (mode: ${args.apply ? 'APPLY' : 'DRY-RUN'})`);

    const reportEntries: ReportEntry[] = [];
    const stats = {
        totalCandidates: 0,
        rematched: 0,
        wouldRematch: 0,
        alreadyMatched: 0,
        skippedDuplicate: 0,
        notFound: 0,
        errors: 0,
    };

    try {
        const user = await User.findOne({
            $or: [
                { username: args.user },
                { email: args.user.toLowerCase() },
            ],
        });

        if (!user) {
            throw new Error(`No user found matching username or email "${args.user}"`);
        }

        logger.info(`Target user: ${user.username} (${user.email}) [${user._id}]`);

        const filter: Record<string, unknown> = {
            user: user._id,
            'formatVerification.status': { $in: args.statuses },
        };
        if (!args.includeIgnored) {
            filter.$or = [
                { 'formatVerification.ignoredAt': null },
                { 'formatVerification.ignoredAt': { $exists: false } },
            ];
        }

        let items = (await CollectionItem.find(filter).populate('album')) as unknown as PopulatedCollectionItem[];

        const formatFilter = args.format ? normalizeStoredFormat(args.format) : null;
        if (formatFilter) {
            items = items.filter(item => normalizeStoredFormat(item.format?.name) === formatFilter);
        }

        if (args.limit) {
            items = items.slice(0, args.limit);
        }

        stats.totalCandidates = items.length;
        logger.info(
            `Found ${items.length} format-issue collection item(s) to process (statuses: ${args.statuses.join(', ')}).`
        );

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const album = item.album;
            const prefix = `[${i + 1}/${items.length}]`;

            if (!album) {
                logger.info(`${prefix} SKIP item ${item._id}: missing album reference`);
                stats.notFound++;
                reportEntries.push({
                    itemId: String(item._id),
                    action: 'not_found',
                    reason: 'missing_album',
                });
                continue;
            }

            const targetFormat = normalizeStoredFormat(item.format?.name);
            const oldDiscogsId = album.discogsId ?? 0;
            const issueStatus = item.formatVerification?.status || 'unknown';
            logger.info(
                `${prefix} [${issueStatus}] ${album.artist} - ${album.title} | Musivault: ${item.format?.name} (target: ${targetFormat}) | current Discogs ID: ${oldDiscogsId || 'none'}`
            );

            if (targetFormat === 'Unknown') {
                logger.info(`  -> SKIP: unsupported target format "${item.format?.name}"`);
                stats.notFound++;
                reportEntries.push({
                    itemId: String(item._id),
                    artist: album.artist,
                    title: album.title,
                    targetFormat: item.format?.name,
                    oldDiscogsId,
                    action: 'not_found',
                    reason: 'unsupported_target_format',
                });
                continue;
            }

            try {
                // 1) If linked to a Discogs release, fetch it to confirm format & get master_id.
                let currentRelease: DiscogsReleaseResponse | null = null;
                let currentDetectedFormat = item.formatVerification?.detectedDiscogsFormat || 'Unknown';
                if (oldDiscogsId > 0) {
                    try {
                        currentRelease = await discogsGet<DiscogsReleaseResponse>(
                            `/releases/${oldDiscogsId}`,
                            {},
                            args.delayMs
                        );
                        currentDetectedFormat = detectDiscogsFormat(currentRelease.formats);
                    } catch (err) {
                        if (axios.isAxiosError(err) && err.response?.status === 404) {
                            logger.warn(`  Current Discogs release ${oldDiscogsId} returned 404; falling back to search.`);
                        } else {
                            throw err;
                        }
                    }
                }

                if (oldDiscogsId > 0 && currentDetectedFormat === targetFormat) {
                    logger.info(
                        `  -> ALREADY MATCHES (${currentDetectedFormat}). ${args.apply ? 'Updating formatVerification to match.' : 'Would mark as match.'}`
                    );
                    if (args.apply) {
                        item.formatVerification = {
                            status: 'match',
                            reasonCode: undefined,
                            detectedDiscogsFormat: targetFormat,
                            checkedAt: new Date(),
                            ignoredAt: null,
                        };
                        await item.save();
                    }
                    stats.alreadyMatched++;
                    reportEntries.push({
                        itemId: String(item._id),
                        artist: album.artist,
                        title: album.title,
                        targetFormat,
                        oldDiscogsId,
                        oldDetectedFormat: currentDetectedFormat,
                        newDiscogsId: oldDiscogsId,
                        matchSource: 'already_matches',
                        action: 'already_matched',
                    });
                    continue;
                }

                // 2) Gather candidates: master versions first, then search fallback.
                const masterId = currentRelease?.master_id || album.masterId || null;
                let candidates: Candidate[] = [];
                if (masterId) {
                    candidates = await findCandidatesFromMaster(
                        masterId,
                        targetFormat,
                        oldDiscogsId,
                        album.year,
                        args.delayMs
                    );
                }
                if (candidates.length === 0) {
                    candidates = await findCandidatesFromSearch(
                        album.artist,
                        album.title,
                        album.year,
                        targetFormat,
                        oldDiscogsId,
                        args.delayMs
                    );
                }

                // 3) Validate top candidates against full /releases/:id + duplicate check.
                let chosen: { candidate: Candidate; releaseData: DiscogsReleaseResponse; detected: string } | null = null;
                let skippedBecauseDuplicate = false;

                for (const candidate of candidates) {
                    let releaseData: DiscogsReleaseResponse;
                    try {
                        releaseData = await discogsGet<DiscogsReleaseResponse>(
                            `/releases/${candidate.id}`,
                            {},
                            args.delayMs
                        );
                    } catch (err) {
                        if (axios.isAxiosError(err) && err.response?.status === 404) continue;
                        throw err;
                    }

                    const detected = detectDiscogsFormat(releaseData.formats);
                    if (detected !== targetFormat) {
                        logger.info(`  [Skip candidate ${candidate.id}] detected=${detected}, wanted=${targetFormat}`);
                        continue;
                    }

                    const existingAlbumDoc = await Album.findOne({ discogsId: releaseData.id }).select('_id').lean();
                    if (existingAlbumDoc) {
                        const duplicate = await CollectionItem.exists({
                            user: user._id,
                            album: existingAlbumDoc._id,
                            'format.name': item.format?.name || targetFormat,
                            _id: { $ne: item._id },
                        });
                        if (duplicate) {
                            logger.info(`  [Skip candidate ${candidate.id}] user already owns this release in format ${item.format?.name}`);
                            skippedBecauseDuplicate = true;
                            continue;
                        }
                    }

                    chosen = { candidate, releaseData, detected };
                    break;
                }

                if (!chosen) {
                    const action = skippedBecauseDuplicate ? 'skipped_duplicate' : 'not_found';
                    const reason = skippedBecauseDuplicate
                        ? 'all_matching_candidates_already_in_user_collection'
                        : 'no_matching_discogs_release_found';
                    logger.info(`  -> ${action.toUpperCase()} (${reason})`);
                    if (skippedBecauseDuplicate) stats.skippedDuplicate++;
                    else stats.notFound++;

                    reportEntries.push({
                        itemId: String(item._id),
                        artist: album.artist,
                        title: album.title,
                        targetFormat,
                        oldDiscogsId,
                        oldDetectedFormat: currentDetectedFormat,
                        masterId,
                        action,
                        reason,
                    });
                    continue;
                }

                const { candidate, releaseData, detected } = chosen;
                const newFormatSummary = (releaseData.formats || [])
                    .map(f => [f.name, ...(f.descriptions || [])].join(', '))
                    .join(' + ');

                if (!args.apply) {
                    logger.info(
                        `  -> WOULD REMATCH [${candidate.source}] ${oldDiscogsId} (${currentDetectedFormat}) => ${releaseData.id} (${detected}) | "${releaseData.title}" [${newFormatSummary}]`
                    );
                    stats.wouldRematch++;
                    reportEntries.push({
                        itemId: String(item._id),
                        artist: album.artist,
                        title: album.title,
                        targetFormat,
                        oldDiscogsId,
                        oldDetectedFormat: currentDetectedFormat,
                        newDiscogsId: releaseData.id,
                        newDiscogsTitle: releaseData.title,
                        newDiscogsFormat: newFormatSummary,
                        matchSource: candidate.source,
                        locallyModified: Boolean(item.locallyModified),
                        action: 'would_rematch',
                    });
                    continue;
                }

                // 4) Apply rematch (mirrors rematchAlbum in collection.controller.ts).
                const mapped = mapReleaseToAlbumUpdate(releaseData, {
                    artist: album.artist,
                    year: '',
                    cover_image: '',
                    thumb: '',
                    genres: [],
                    styles: [],
                });
                const newAlbum = await upsertAlbumFromDiscogs({ discogsId: releaseData.id, ...mapped });
                const newAlbumId = newAlbum._id as mongoose.Types.ObjectId;

                const duplicate = await CollectionItem.exists({
                    user: user._id,
                    album: newAlbumId,
                    'format.name': item.format?.name || targetFormat,
                    _id: { $ne: item._id },
                });
                if (duplicate) {
                    logger.info(`  -> SKIPPED DUPLICATE before save for release ${releaseData.id}`);
                    stats.skippedDuplicate++;
                    reportEntries.push({
                        itemId: String(item._id),
                        artist: album.artist,
                        title: album.title,
                        targetFormat,
                        oldDiscogsId,
                        newDiscogsId: releaseData.id,
                        action: 'skipped_duplicate',
                        reason: 'duplicate_check_before_save',
                    });
                    continue;
                }

                const newPriceCache = args.skipPrices
                    ? undefined
                    : buildPriceCache(await getMarketplaceStats(releaseData.id, { retryOnRateLimit: true }));

                const customCover = !args.keepOverrides ? item.albumOverrides?.cover_image : null;

                (item as unknown as ICollectionItem).album = newAlbumId;
                item.format = buildUpdatedFormat(item.format, releaseData.formats, targetFormat);
                item.priceCache = newPriceCache;
                item.formatVerification = {
                    status: 'match',
                    reasonCode: undefined,
                    detectedDiscogsFormat: detected,
                    checkedAt: new Date(),
                    ignoredAt: null,
                };
                if (oldDiscogsId !== releaseData.id) {
                    item.discogsInstanceId = undefined;
                }
                if (!args.keepOverrides) {
                    item.albumOverrides = null;
                    item.locallyModified = false;
                }

                await item.save();

                if (newPriceCache) {
                    await recordReleasePriceSnapshot(releaseData.id, newPriceCache);
                }

                if (customCover && customCover !== album.cover_image && customCover !== newAlbum.cover_image) {
                    await removeStoredCover(customCover);
                }

                await clearItemNotifications(user._id, item._id as mongoose.Types.ObjectId);

                logger.info(
                    `  -> REMATCHED [${candidate.source}] ${oldDiscogsId} (${currentDetectedFormat}) => ${releaseData.id} (${detected}) | "${releaseData.title}" [${newFormatSummary}]`
                );
                stats.rematched++;
                reportEntries.push({
                    itemId: String(item._id),
                    artist: album.artist,
                    title: album.title,
                    targetFormat,
                    oldDiscogsId,
                    oldDetectedFormat: currentDetectedFormat,
                    newDiscogsId: releaseData.id,
                    newDiscogsTitle: releaseData.title,
                    newDiscogsFormat: newFormatSummary,
                    matchSource: candidate.source,
                    action: 'rematched',
                });
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                logger.error({ err }, `  -> ERROR processing item ${item._id}: ${message}`);
                stats.errors++;
                reportEntries.push({
                    itemId: String(item._id),
                    artist: album.artist,
                    title: album.title,
                    targetFormat,
                    oldDiscogsId,
                    action: 'error',
                    reason: message,
                });
            }
        }

        const safeUser = user.username.replace(/[^a-zA-Z0-9_-]/g, '_');
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const reportPath = args.report || path.join(REPORTS_DIR, `format-fix-${safeUser}-${ts}.json`);
        ensureReportsDir(reportPath);

        const report = {
            generatedAt: new Date().toISOString(),
            mode: args.apply ? 'apply' : 'dry-run',
            user: { id: String(user._id), username: user.username, email: user.email },
            options: {
                format: formatFilter,
                statuses: args.statuses,
                includeIgnored: args.includeIgnored,
                limit: args.limit,
                skipPrices: args.skipPrices,
                keepOverrides: args.keepOverrides,
            },
            summary: stats,
            entries: reportEntries,
        };
        fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

        logger.info('\nFormat mismatch fix complete');
        logger.info(`Mode:              ${args.apply ? 'APPLY' : 'DRY-RUN (no changes written)'}`);
        logger.info(`User:              ${user.username}`);
        logger.info(`Total processed:   ${stats.totalCandidates}`);
        logger.info(args.apply ? `Rematched:         ${stats.rematched}` : `Would rematch:     ${stats.wouldRematch}`);
        logger.info(`Already matched:   ${stats.alreadyMatched}`);
        logger.info(`Skipped duplicate: ${stats.skippedDuplicate}`);
        logger.info(`Not found:         ${stats.notFound}`);
        logger.info(`Errors:            ${stats.errors}`);
        logger.info(`Report saved to:   ${reportPath}`);
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) {
    run().catch(error => {
        logger.error({ err: error }, 'Format mismatch fix failed');
        process.exit(1);
    });
}
