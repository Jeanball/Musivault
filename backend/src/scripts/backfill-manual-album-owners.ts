/**
 * Gives every manual album an owner (A-3): before this, a manual album was found and reused by
 * title+artist alone, with no check on who else's collection item already pointed at it, so an
 * import under one user could land on — and later edit — an album that another, unrelated user
 * had actually created and was relying on.
 *
 * For each ownerless manual album: if only one user's collection items reference it, that user
 * becomes its owner. If more than one user's items reference it (the bug this fixes), the first
 * owner (earliest collection item) keeps the original document; every other owner gets their own
 * clone of the album, with their own collection items repointed at it. No data already on the
 * document is dropped or merged; it is simply no longer shared.
 *
 * Usage: npx ts-node src/scripts/backfill-manual-album-owners.ts
 */

import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'path';
import Album from '../models/Album';
import CollectionItem from '../models/CollectionItem';
import { logger } from '../config/logger.config';

dotenv.config({ path: path.join(__dirname, '../../.env') });

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/musivault';

async function connectDB() {
    logger.info('Connecting to MongoDB...');
    await mongoose.connect(MONGO_URI);
    logger.info('✅ Connected to MongoDB');
}

export async function backfillManualAlbumOwners(isStandalone = false) {
    if (isStandalone) {
        await connectDB();
    }

    let assigned = 0;
    let split = 0;

    try {
        const albums = await Album.find({ isManual: true, user: { $exists: false } });
        logger.info(`[ManualAlbumOwners] ${albums.length} ownerless manual album(s) to assign`);

        for (const album of albums) {
            const items = await CollectionItem.find({ album: album._id }).sort({ addedAt: 1 });
            if (items.length === 0) continue; // Orphaned; nothing to assign it to.

            const ownersInOrder: mongoose.Types.ObjectId[] = [];
            for (const item of items) {
                if (!ownersInOrder.some(owner => String(owner) === String(item.user))) ownersInOrder.push(item.user);
            }

            const [firstOwner, ...otherOwners] = ownersInOrder;
            album.user = firstOwner;
            await album.save();
            assigned++;

            for (const owner of otherOwners) {
                const clone = new Album({
                    ...album.toObject(),
                    _id: undefined,
                    user: owner,
                });
                await clone.save();
                await CollectionItem.updateMany(
                    { album: album._id, user: owner },
                    { $set: { album: clone._id } }
                );
                split++;
                logger.debug(`[ManualAlbumOwners] Split "${album.title}" for a second owner`);
            }
        }

        logger.info(`[ManualAlbumOwners] Done: ${assigned} album(s) assigned, ${split} split off for a second owner`);
    } finally {
        if (isStandalone) {
            await mongoose.disconnect();
            logger.info('Disconnected from MongoDB');
        }
    }
}

if (require.main === module) {
    backfillManualAlbumOwners(true)
        .then(() => process.exit(0))
        .catch(err => {
            logger.error({ err }, '[ManualAlbumOwners] Migration failed');
            process.exit(1);
        });
}
