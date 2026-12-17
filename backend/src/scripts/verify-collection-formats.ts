/**
 * Verify collection item formats against their linked Discogs releases.
 *
 * Musivault is treated as the source of truth for the intended format.
 * This script audits every collection item with a Discogs release ID and
 * reports where the stored item format does not match the Discogs release.
 *
 * Usage:
 *   npx ts-node src/scripts/verify-collection-formats.ts
 *   npm run verify-collection-formats
 */

import dotenv from 'dotenv';
import mongoose from 'mongoose';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import CollectionItem, { ICollectionItem } from '../models/CollectionItem';
import Album, { IAlbum } from '../models/Album';
import '../models/User';
import { logger } from '../config/logger.config';

dotenv.config({ path: path.join(__dirname, '../../.env') });

const DISCOGS_SECRET = process.env.DISCOGS_SECRET;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/musivault';
const RATE_LIMIT_DELAY_MS = 2500;
const REPORTS_DIR = path.join(__dirname, '../../logs/audits');

interface DiscogsRelease {
    id: number;
    title: string;
    artists?: { name: string }[];
    formats?: { name?: string; descriptions?: string[] }[];
}

/** A collection item as the query below returns it: lean, with the album and the username populated. */
type PopulatedItem = Omit<ICollectionItem, 'album' | 'user' | 'formatVerification'> & {
    formatVerification?: Parameters<typeof buildVerificationState>[1];
    _id: mongoose.Types.ObjectId;
    album: IAlbum | null;
    user?: { username?: string } | null;
};

interface VerificationEntry {
    itemId: string;
    username?: string;
    storedArtist: string;
    storedAlbum: string;
    storedYear?: string;
    storedFormat: string;
    discogsId: number;
    detectedDiscogsFormat: string;
    discogsFormats: string[];
    status: 'match' | 'mismatch' | 'unknown' | 'error';
    reasonCode?: 'format_mismatch' | 'missing_discogs_association' | 'discogs_format_unclassified' | 'discogs_lookup_failed';
}

interface PersistedVerificationState {
    status: VerificationEntry['status'];
    reasonCode?: VerificationEntry['reasonCode'];
    detectedDiscogsFormat?: string;
    checkedAt: Date;
    ignoredAt?: Date | string | null;
}

function buildVerificationState(
    entry: VerificationEntry,
    previousVerification?: {
        status?: VerificationEntry['status'];
        reasonCode?: VerificationEntry['reasonCode'];
        detectedDiscogsFormat?: string;
        ignoredAt?: Date | string | null;
    } | null
) {
    const detectedDiscogsFormat = entry.detectedDiscogsFormat !== 'Unknown'
        ? entry.detectedDiscogsFormat
        : undefined;
    const shouldPreserveIgnore = Boolean(
        previousVerification?.ignoredAt
        && previousVerification.status === entry.status
        && previousVerification.reasonCode === entry.reasonCode
        && previousVerification.detectedDiscogsFormat === detectedDiscogsFormat
    );

    return {
        status: entry.status,
        reasonCode: entry.reasonCode || undefined,
        detectedDiscogsFormat,
        checkedAt: new Date(),
        ignoredAt: shouldPreserveIgnore ? previousVerification?.ignoredAt : undefined
    } satisfies PersistedVerificationState;
}

function ensureReportsDir() {
    if (!fs.existsSync(REPORTS_DIR)) {
        fs.mkdirSync(REPORTS_DIR, { recursive: true });
    }
}

async function connectDB() {
    await mongoose.connect(MONGO_URI);
    logger.info('Connected to MongoDB');
}

async function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizeStoredFormat(input?: string | null): string {
    const value = (input || '').toLowerCase().trim();
    if (value.includes('vinyl') || value.includes('lp')) return 'Vinyl';
    if (value.includes('cd')) return 'CD';
    if (value.includes('cassette')) return 'Cassette';
    return input || 'Unknown';
}

function detectDiscogsFormat(formats?: { name?: string; descriptions?: string[] }[]): string {
    if (!formats?.length) return 'Unknown';

    const formatNames = formats
        .map(format => format.name?.toLowerCase().trim())
        .filter(Boolean) as string[];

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

async function fetchDiscogsRelease(discogsId: number): Promise<DiscogsRelease> {
    if (!DISCOGS_SECRET) {
        throw new Error('DISCOGS_SECRET is missing in .env');
    }

    await sleep(RATE_LIMIT_DELAY_MS);

    const response = await axios.get<DiscogsRelease>(`https://api.discogs.com/releases/${discogsId}`, {
        headers: {
            Authorization: `Discogs token=${DISCOGS_SECRET}`,
            'User-Agent': 'Musivault/1.10 (+https://github.com/Musivault)'
        }
    });

    return response.data;
}

async function run() {
    ensureReportsDir();
    await connectDB();

    try {
        if (!Album) {
            throw new Error('Album model missing');
        }

        const items = await CollectionItem.find({})
            .populate('album')
            .populate('user', 'username')
            .lean();

        logger.info(`Verifying ${items.length} collection items...`);

        const entries: VerificationEntry[] = [];
        let matches = 0;
        let mismatches = 0;
        let unknown = 0;
        let errors = 0;
        let manualSkipped = 0;
        let ignored = 0;
        const ignoredEntries: VerificationEntry[] = [];

        for (let index = 0; index < items.length; index++) {
            const item = items[index] as unknown as PopulatedItem;
            const album = item.album;
            const username = item.user?.username;

            if (album?.isManual && !album?.discogsId) {
                await CollectionItem.updateOne(
                    { _id: item._id },
                    { $unset: { formatVerification: "" } }
                );
                manualSkipped++;
                continue;
            }

            if (!album?.discogsId) {
                const entry: VerificationEntry = {
                    itemId: String(item._id),
                    username,
                    storedArtist: album?.artist || 'Unknown',
                    storedAlbum: album?.title || 'Unknown',
                    storedYear: album?.year || '',
                    storedFormat: item.format?.name || 'Unknown',
                    discogsId: 0,
                    detectedDiscogsFormat: 'Unknown',
                    discogsFormats: [],
                    status: 'unknown',
                    reasonCode: 'missing_discogs_association'
                };
                entries.push(entry);
                const verificationState = buildVerificationState(entry, item.formatVerification);
                if (verificationState.ignoredAt) {
                    ignored++;
                    ignoredEntries.push(entry);
                }
                await CollectionItem.updateOne(
                    { _id: item._id },
                    { $set: { formatVerification: verificationState } }
                );
                unknown++;
                continue;
            }

            const storedFormat = normalizeStoredFormat(item.format?.name);
            logger.info(`[${index + 1}/${items.length}] Checking ${album.artist} - ${album.title} (${storedFormat})`);

            try {
                const release = await fetchDiscogsRelease(album.discogsId);
                const detectedDiscogsFormat = detectDiscogsFormat(release.formats);
                const discogsFormats = (release.formats || [])
                    .map(format => format.name)
                    .filter(Boolean) as string[];

                const baseEntry: VerificationEntry = {
                    itemId: String(item._id),
                    username,
                    storedArtist: album.artist,
                    storedAlbum: album.title,
                    storedYear: album.year,
                    storedFormat,
                    discogsId: album.discogsId,
                    detectedDiscogsFormat,
                    discogsFormats,
                    status: 'match'
                };

                if (detectedDiscogsFormat === 'Unknown') {
                    baseEntry.status = 'unknown';
                    baseEntry.reasonCode = 'discogs_format_unclassified';
                    unknown++;
                } else if (storedFormat !== detectedDiscogsFormat) {
                    baseEntry.status = 'mismatch';
                    baseEntry.reasonCode = 'format_mismatch';
                    mismatches++;
                } else {
                    matches++;
                }

                entries.push(baseEntry);
                const verificationState = buildVerificationState(baseEntry, item.formatVerification);
                if (verificationState.ignoredAt) {
                    ignored++;
                    ignoredEntries.push(baseEntry);
                }
                await CollectionItem.updateOne(
                    { _id: item._id },
                    { $set: { formatVerification: verificationState } }
                );
            } catch {
                errors++;
                const entry: VerificationEntry = {
                    itemId: String(item._id),
                    username,
                    storedArtist: album.artist,
                    storedAlbum: album.title,
                    storedYear: album.year,
                    storedFormat,
                    discogsId: album.discogsId,
                    detectedDiscogsFormat: 'Unknown',
                    discogsFormats: [],
                    status: 'error',
                    reasonCode: 'discogs_lookup_failed'
                };
                entries.push(entry);
                const verificationState = buildVerificationState(entry, item.formatVerification);
                if (verificationState.ignoredAt) {
                    ignored++;
                    ignoredEntries.push(entry);
                }
                await CollectionItem.updateOne(
                    { _id: item._id },
                    { $set: { formatVerification: verificationState } }
                );
            }
        }

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const reportPath = path.join(REPORTS_DIR, `format-verification-${timestamp}.json`);
        const report = {
            generatedAt: new Date().toISOString(),
            summary: {
                total: items.length,
                matches,
                mismatches,
                unknown,
                errors,
                ignored,
                manualSkipped
            },
            mismatches: entries.filter(entry => entry.status === 'mismatch'),
            unknown: entries.filter(entry => entry.status === 'unknown'),
            errors: entries.filter(entry => entry.status === 'error'),
            ignored: ignoredEntries,
            all: entries
        };

        fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

        logger.info('\nFormat verification complete');
        logger.info(`Matches: ${matches}`);
        logger.info(`Mismatches: ${mismatches}`);
        logger.info(`Unknown: ${unknown}`);
        logger.info(`Errors: ${errors}`);
        logger.info(`Ignored: ${ignored}`);
        logger.info(`Manual skipped: ${manualSkipped}`);
        logger.info(`Report saved to: ${reportPath}`);
    } finally {
        await mongoose.disconnect();
    }
}

run().catch(error => {
    logger.error({ err: error }, 'Format verification failed');
    process.exit(1);
});
