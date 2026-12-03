import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/User', () => ({
    default: {
        aggregate: vi.fn(),
        distinct: vi.fn(),
        updateOne: vi.fn(),
        collection: { createIndex: vi.fn() },
    },
}));

import User from '../models/User';
import { backfillUsernameUniqueness } from './backfill-username-uniqueness';

describe('backfillUsernameUniqueness', () => {
    beforeEach(() => vi.clearAllMocks());

    it('does nothing and still creates the index when there are no duplicates', async () => {
        vi.mocked(User.aggregate).mockResolvedValue([]);
        vi.mocked(User.distinct).mockResolvedValue(['alex', 'sam']);

        await backfillUsernameUniqueness();

        expect(User.updateOne).not.toHaveBeenCalled();
        expect(User.collection.createIndex).toHaveBeenCalledWith({ username: 1 }, { unique: true, background: true });
    });

    it('renames every duplicate past the first, avoiding a name already taken', async () => {
        vi.mocked(User.aggregate).mockResolvedValue([
            { _id: 'alex', ids: ['id-1', 'id-2', 'id-3'], count: 3 },
        ]);
        // "alex-2" already exists as someone else's name, so the second duplicate must skip it.
        vi.mocked(User.distinct).mockResolvedValue(['alex', 'alex-2']);

        await backfillUsernameUniqueness();

        expect(User.updateOne).toHaveBeenCalledWith({ _id: 'id-2' }, { $set: { username: 'alex-3' } });
        expect(User.updateOne).toHaveBeenCalledWith({ _id: 'id-3' }, { $set: { username: 'alex-4' } });
        expect(User.updateOne).toHaveBeenCalledTimes(2);
        expect(User.collection.createIndex).toHaveBeenCalledWith({ username: 1 }, { unique: true, background: true });
    });
});
