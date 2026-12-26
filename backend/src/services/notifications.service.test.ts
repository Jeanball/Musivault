import { beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';

const { notificationModel, collectionItemModel } = vi.hoisted(() => ({
  notificationModel: {
    find: vi.fn(),
    findOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
    countDocuments: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  collectionItemModel: {
    updateOne: vi.fn(),
    bulkWrite: vi.fn(),
  },
}));

vi.mock('../models/Notification', () => ({ default: notificationModel }));
vi.mock('../models/CollectionItem', () => ({ default: collectionItemModel }));

import {
  clearItemNotifications,
  countUnreadNotifications,
  dismissAllNotifications,
  dismissNotification,
  listUnreadNotifications,
  upsertManualMatchNotification,
} from './notifications.service';

describe('notifications.service', () => {
  const userId = new mongoose.Types.ObjectId();
  const itemId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists unread notifications for a user, optionally filtered by itemId', async () => {
    const lean = vi.fn().mockResolvedValue([{ _id: 'n1' }]);
    const sort = vi.fn().mockReturnValue({ lean });
    notificationModel.find.mockReturnValue({ sort });

    const rows = await listUnreadNotifications(userId, itemId);

    expect(notificationModel.find).toHaveBeenCalledWith({ user: userId, status: 'unread', itemId });
    expect(sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(rows).toEqual([{ _id: 'n1' }]);
  });

  it('counts unread notifications scoped to the user', async () => {
    notificationModel.countDocuments.mockResolvedValue(3);

    expect(await countUnreadNotifications(userId)).toBe(3);
    expect(notificationModel.countDocuments).toHaveBeenCalledWith({ user: userId, status: 'unread' });
  });

  it('upserts at most one unread manual_album_match notification per item', async () => {
    const payload = {
      albumTitle: 'Debut',
      albumArtist: 'Indie Act',
      albumFormat: 'Vinyl',
      candidate: {
        discogsType: 'master' as const,
        discogsId: 555,
        masterId: 555,
        title: 'Debut',
        artist: 'Indie Act',
        matchReason: 'artist_title' as const,
      },
    };

    await upsertManualMatchNotification({ userId, itemId, payload });

    expect(notificationModel.findOneAndUpdate).toHaveBeenCalledWith(
      { user: userId, type: 'manual_album_match', itemId, status: 'unread' },
      { $set: { payload, status: 'unread' } },
      { upsert: true, new: true }
    );
  });

  it('dismisses a notification and records both discogsId and masterId as ignored on the item', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    notificationModel.findOne.mockResolvedValue({
      _id: 'n1',
      user: userId,
      type: 'manual_album_match',
      itemId,
      status: 'unread',
      payload: {
        albumTitle: 'Debut',
        albumArtist: 'Indie Act',
        albumFormat: 'Vinyl',
        candidate: {
          discogsType: 'release',
          discogsId: 1001,
          masterId: 555,
          title: 'Debut',
          artist: 'Indie Act',
          matchReason: 'catno',
        },
      },
      save,
    });

    const dismissed = await dismissNotification(userId, 'n1');

    expect(dismissed).toBe(true);
    expect(save).toHaveBeenCalled();
    expect(collectionItemModel.updateOne).toHaveBeenCalledWith(
      { _id: itemId, user: userId },
      { $addToSet: { 'manualMatchCheck.ignoredDiscogsIds': { $each: [1001, 555] } } }
    );
  });

  it('disables future checks on the item when disableItemChecks is true', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    notificationModel.findOne.mockResolvedValue({
      _id: 'n1',
      user: userId,
      type: 'manual_album_match',
      itemId,
      status: 'unread',
      payload: {
        albumTitle: 'Demo',
        albumArtist: 'Local Band',
        albumFormat: 'Cassette',
        candidate: {
          discogsType: 'release',
          discogsId: 42,
          title: 'Demo',
          artist: 'Local Band',
          matchReason: 'artist_title',
        },
      },
      save,
    });

    await dismissNotification(userId, 'n1', { disableItemChecks: true });

    expect(collectionItemModel.updateOne).toHaveBeenCalledWith(
      { _id: itemId, user: userId },
      {
        $addToSet: { 'manualMatchCheck.ignoredDiscogsIds': { $each: [42] } },
        $set: { 'manualMatchCheck.disabled': true },
      }
    );
  });

  it('returns false when the notification does not belong to the user', async () => {
    notificationModel.findOne.mockResolvedValue(null);

    expect(await dismissNotification(userId, 'missing')).toBe(false);
    expect(collectionItemModel.updateOne).not.toHaveBeenCalled();
  });

  it('dismisses all unread notifications and records their ignored ids in bulk', async () => {
    const n1Id = new mongoose.Types.ObjectId();
    notificationModel.find.mockReturnValue({
      lean: vi.fn().mockResolvedValue([{
        _id: n1Id,
        type: 'manual_album_match',
        itemId,
        payload: {
          candidate: { discogsType: 'master', discogsId: 777, masterId: 777 },
        },
      }]),
    });

    const count = await dismissAllNotifications(userId);

    expect(count).toBe(1);
    expect(collectionItemModel.bulkWrite).toHaveBeenCalledWith([{
      updateOne: {
        filter: { _id: itemId, user: userId },
        update: { $addToSet: { 'manualMatchCheck.ignoredDiscogsIds': { $each: [777] } } },
      },
    }]);
    expect(notificationModel.updateMany).toHaveBeenCalledWith(
      { _id: { $in: [n1Id] }, user: userId },
      { $set: { status: 'dismissed' } }
    );
  });

  it('deletes all notifications for a collection item on clearItemNotifications', async () => {
    await clearItemNotifications(userId, itemId);

    expect(notificationModel.deleteMany).toHaveBeenCalledWith({ user: userId, itemId });
  });
});
