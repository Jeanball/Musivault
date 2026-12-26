import { createContext, useContext } from 'react';

export interface NotificationsContextType {
  /** Number of unread notifications waiting for the signed-in user. */
  count: number;
  /** Re-fetch the unread count (e.g. after dismissing a notification or rematching an album). */
  refresh: () => Promise<void>;
}

const noop = async () => undefined;

export const NotificationsContext = createContext<NotificationsContextType>({
  count: 0,
  refresh: noop,
});

/** Read the signed-in user's unread notification count and refresh helper. */
export const useNotifications = () => useContext(NotificationsContext);
