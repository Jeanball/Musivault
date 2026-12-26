import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { logger } from '../config/logger.config';
import {
  countUnreadNotifications,
  dismissAllNotifications,
  dismissNotification,
  listUnreadNotifications,
} from '../services/notifications.service';

/** List unread notifications for the signed-in user, optionally filtered by `itemId`. */
export async function getNotifications(req: Request, res: Response) {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const rawItemId = typeof req.query.itemId === 'string' ? req.query.itemId : undefined;
    let itemObjectId: mongoose.Types.ObjectId | undefined;
    if (rawItemId) {
      if (!mongoose.isValidObjectId(rawItemId)) {
        res.status(400).json({ message: 'Invalid itemId' });
        return;
      }
      itemObjectId = new mongoose.Types.ObjectId(rawItemId);
    }

    const notifications = await listUnreadNotifications(req.user._id, itemObjectId);
    res.status(200).json({ notifications });
  } catch (error: unknown) {
    logger.error({ err: error }, 'Error fetching notifications');
    res.status(500).json({ message: 'Internal server error' });
  }
}

/** Return the unread notification count for the signed-in user. */
export async function getNotificationCount(req: Request, res: Response) {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const count = await countUnreadNotifications(req.user._id);
    res.status(200).json({ count });
  } catch (error: unknown) {
    logger.error({ err: error }, 'Error counting notifications');
    res.status(500).json({ message: 'Internal server error' });
  }
}

/** Dismiss a single notification; optional `{ disableItemChecks: true }` disables future checks on that item. */
export async function dismissUserNotification(req: Request, res: Response) {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const { notificationId } = req.params;
    if (!mongoose.isValidObjectId(notificationId)) {
      res.status(400).json({ message: 'Invalid notificationId' });
      return;
    }

    const disableItemChecks = req.body?.disableItemChecks === true;
    const found = await dismissNotification(req.user._id, notificationId, { disableItemChecks });
    if (!found) {
      res.status(404).json({ message: 'Notification not found' });
      return;
    }

    res.status(200).json({ dismissed: true });
  } catch (error: unknown) {
    logger.error({ err: error }, 'Error dismissing notification');
    res.status(500).json({ message: 'Internal server error' });
  }
}

/** Dismiss all unread notifications for the signed-in user. */
export async function dismissAllUserNotifications(req: Request, res: Response) {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const dismissed = await dismissAllNotifications(req.user._id);
    res.status(200).json({ dismissed });
  } catch (error: unknown) {
    logger.error({ err: error }, 'Error dismissing all notifications');
    res.status(500).json({ message: 'Internal server error' });
  }
}
