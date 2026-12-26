import { client } from './client';
import type { UserNotification } from '../types/notification.types';

/** Fetch unread notifications for the signed-in user, optionally scoped to one collection item. */
export async function getNotifications(itemId?: string): Promise<UserNotification[]> {
  const { data } = await client.get<{ notifications: UserNotification[] }>('/notifications', {
    params: itemId ? { itemId } : undefined,
  });
  return data.notifications;
}

/** Lightweight unread notification count for navigation and settings badges. */
export async function getNotificationCount(): Promise<number> {
  const { data } = await client.get<{ count: number }>('/notifications/count');
  return data.count;
}

/**
 * Dismiss a notification. When `disableItemChecks` is true, future weekly Discogs checks
 * are also turned off for the underlying manual album.
 */
export async function dismissNotification(
  notificationId: string,
  options?: { disableItemChecks?: boolean }
): Promise<void> {
  await client.post(`/notifications/${notificationId}/dismiss`, {
    disableItemChecks: options?.disableItemChecks ?? false,
  });
}

/** Dismiss all unread notifications for the signed-in user. */
export async function dismissAllNotifications(): Promise<number> {
  const { data } = await client.post<{ dismissed: number }>('/notifications/dismiss-all');
  return data.dismissed;
}
