/**
 * Renames a duplicate username and creates the unique index on it (black-box C): self-signup
 * never checked for a duplicate username, only email, so two accounts could end up with the
 * same one. A unique index can't be created while a duplicate still exists, so every username
 * after the first one in a group is renamed with a numeric suffix (`alex-2`, `alex-3`, ...)
 * before the index is built.
 *
 * Usage: npx ts-node src/scripts/backfill-username-uniqueness.ts
 */

import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'path';
import User from '../models/User';
import { logger } from '../config/logger.config';

dotenv.config({ path: path.join(__dirname, '../../.env') });

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/musivault';

async function connectDB() {
    logger.info('Connecting to MongoDB...');
    await mongoose.connect(MONGO_URI);
    logger.info('✅ Connected to MongoDB');
}

export async function backfillUsernameUniqueness(isStandalone = false) {
    if (isStandalone) {
        await connectDB();
    }

    let renamed = 0;

    try {
        const duplicateGroups = await User.aggregate<{ _id: string; ids: mongoose.Types.ObjectId[] }>([
            { $group: { _id: '$username', ids: { $push: '$_id' }, count: { $sum: 1 } } },
            { $match: { count: { $gt: 1 } } },
        ]);
        logger.info(`[UsernameUniqueness] ${duplicateGroups.length} duplicate username(s) to rename`);

        const taken = new Set((await User.distinct('username')) as string[]);

        for (const group of duplicateGroups) {
            // The first id keeps the name; every other one is renamed.
            for (const id of group.ids.slice(1)) {
                let suffix = 2;
                let candidate = `${group._id}-${suffix}`;
                while (taken.has(candidate)) {
                    suffix++;
                    candidate = `${group._id}-${suffix}`;
                }
                taken.add(candidate);
                await User.updateOne({ _id: id }, { $set: { username: candidate } });
                renamed++;
                logger.debug(`[UsernameUniqueness] Renamed a duplicate of "${group._id}" to "${candidate}"`);
            }
        }

        await User.collection.createIndex({ username: 1 }, { unique: true, background: true });
        logger.info(`[UsernameUniqueness] Done: ${renamed} username(s) renamed, unique index ensured`);
    } finally {
        if (isStandalone) {
            await mongoose.disconnect();
            logger.info('Disconnected from MongoDB');
        }
    }
}

if (require.main === module) {
    backfillUsernameUniqueness(true)
        .then(() => process.exit(0))
        .catch(err => {
            logger.error({ err }, '[UsernameUniqueness] Migration failed');
            process.exit(1);
        });
}
