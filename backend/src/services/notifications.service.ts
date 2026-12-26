import mongoose from 'mongoose';
import CollectionItem from '../models/CollectionItem';
import Notification, { IManualAlbumMatchPayload, INotification } from '../models/Notification';

/** Collect the Discogs ids that identify a candidate so dismissing it ignores both release and master. */
function candidateDiscogsIds(payload: IManualAlbumMatchPayload): number[] {
  const ids = new Set<number>([payload.candidate.discogsId]);
  if (payload.candidate.masterId) {
    ids.add(payload.candidate.masterId);
  }
  return [...ids];
}

/**
 * List the user's unread notifications, newest first.
 * Optionally narrowed to a single collection item (for the album detail banner).
 */
export async function listUnreadNotifications(
  userId: mongoose.Types.ObjectId,
  itemId?: mongoose.Types.ObjectId
): Promise<INotification[]> {
  const filter: Record<string, unknown> = { user: userId, status: 'unread' };
  if (itemId) {
    filter.itemId = itemId;
  }
  return Notification.find(filter).sort({ createdAt: -1 }).lean<INotification[]>();
}

/** Count unread notifications for a user (used for the navbar and Settings badges). */
export async function countUnreadNotifications(userId: mongoose.Types.ObjectId): Promise<number> {
  return Notification.countDocuments({ user: userId, status: 'unread' });
}

/**
 * Create or refresh the active unread manual-album match notification for one item.
 * Keeps at most one unread notification per item so repeated runs never duplicate entries.
 */
export async function upsertManualMatchNotification(params: {
  userId: mongoose.Types.ObjectId;
  itemId: mongoose.Types.ObjectId;
  payload: IManualAlbumMatchPayload;
}): Promise<void> {
  await Notification.findOneAndUpdate(
    {
      user: params.userId,
      type: 'manual_album_match',
      itemId: params.itemId,
      status: 'unread',
    },
    {
      $set: {
        payload: params.payload,
        status: 'unread',
      },
    },
    { upsert: true, new: true }
  );
}

/**
 * Dismiss a single notification belonging to `userId`.
 * For manual-album matches, records the candidate's Discogs ids on the item so future
 * weekly checks do not re-notify the same wrong suggestion; when `disableItemChecks` is
 * true, also opts the manual album out of future checks altogether.
 * @returns true when the notification existed for this user, false otherwise
 */
export async function dismissNotification(
  userId: mongoose.Types.ObjectId,
  notificationId: string,
  { disableItemChecks = false }: { disableItemChecks?: boolean } = {}
): Promise<boolean> {
  const notification = await Notification.findOne({ _id: notificationId, user: userId });
  if (!notification) return false;

  notification.status = 'dismissed';
  await notification.save();

  if (notification.type === 'manual_album_match') {
    const ignoredIds = candidateDiscogsIds(notification.payload);
    const update: Record<string, unknown> = {
      $addToSet: { 'manualMatchCheck.ignoredDiscogsIds': { $each: ignoredIds } },
    };
    if (disableItemChecks) {
      update.$set = { 'manualMatchCheck.disabled': true };
    }
    await CollectionItem.updateOne({ _id: notification.itemId, user: userId }, update);
  }

  return true;
}

/**
 * Dismiss every unread notification belonging to `userId` and remember each dismissed
 * candidate id on its manual album so the next weekly check will not re-notify it.
 * @returns number of notifications dismissed
 */
export async function dismissAllNotifications(userId: mongoose.Types.ObjectId): Promise<number> {
  const unread = await Notification.find({ user: userId, status: 'unread' }).lean<INotification[]>();
  if (unread.length === 0) return 0;

  const itemUpdates = unread
    .filter((n) => n.type === 'manual_album_match')
    .map((n) => ({
      updateOne: {
        filter: { _id: n.itemId, user: userId },
        update: {
          $addToSet: {
            'manualMatchCheck.ignoredDiscogsIds': { $each: candidateDiscogsIds(n.payload) },
          },
        },
      },
    }));

  if (itemUpdates.length > 0) {
    await CollectionItem.bulkWrite(itemUpdates);
  }

  await Notification.updateMany(
    { _id: { $in: unread.map((n) => n._id) }, user: userId },
    { $set: { status: 'dismissed' } }
  );

  return unread.length;
}

/**
 * Delete all notifications tied to a collection item (called after a successful rematch
 * or when the item is removed from the user's collection).
 */
export async function clearItemNotifications(
  userId: mongoose.Types.ObjectId,
  itemId: mongoose.Types.ObjectId | string
): Promise<void> {
  await Notification.deleteMany({ user: userId, itemId });
}
