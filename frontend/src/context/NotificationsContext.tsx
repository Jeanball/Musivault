import React, { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getNotificationCount } from '../api/notifications';
import { useRefreshOnVisible } from '../hooks/useRefreshOnVisible';
import { NotificationsContext } from './useNotifications';

/**
 * Tracks the signed-in user's unread notification count for the navbar and Settings badges.
 * Refreshes on mount and when the browser tab returns to the foreground.
 */
export const NotificationsProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      setCount(await getNotificationCount());
    } catch (error) {
      // Keep the previous badge count on transient errors.
      console.error('Failed to fetch notification count:', error);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useRefreshOnVisible(() => void refresh());

  const value = useMemo(() => ({ count, refresh }), [count, refresh]);

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
};
