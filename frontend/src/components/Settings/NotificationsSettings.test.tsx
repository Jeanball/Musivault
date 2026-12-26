import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import NotificationsSettings from './NotificationsSettings';
import { dismissAllNotifications, dismissNotification, getNotifications } from '../../api/notifications';
import { useDiscogsPending } from '../../context/DiscogsPendingContext';
import type { UserNotification } from '../../types/notification.types';

const refreshCount = vi.fn().mockResolvedValue(undefined);
const dismissNotice = vi.fn();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key) }),
}));
vi.mock('../../api/notifications', () => ({
  getNotifications: vi.fn(),
  dismissNotification: vi.fn(),
  dismissAllNotifications: vi.fn(),
}));
vi.mock('../../context/useNotifications', () => ({
  useNotifications: () => ({ count: 1, refresh: refreshCount }),
}));
vi.mock('../../context/DiscogsPendingContext', () => ({
  useDiscogsPending: vi.fn(),
}));
vi.mock('../../utils/toast', () => ({
  toastService: { success: vi.fn(), error: vi.fn() },
}));

const emptyDiscogsPending = () => ({
  newOnDiscogs: 0,
  merged: 0,
  flagged: 0,
  wantsNew: 0,
  wantsRemoved: 0,
  count: 0,
  showNotice: false,
  dismissNotice,
  refresh: vi.fn(),
});

const sampleNotification = (overrides: Partial<UserNotification> = {}): UserNotification => ({
  _id: 'notif-1',
  type: 'manual_album_match',
  itemId: 'item-42',
  status: 'unread',
  payload: {
    albumTitle: 'Brand New Album',
    albumArtist: 'Indie Band',
    albumFormat: 'Vinyl',
    candidate: {
      discogsType: 'master',
      discogsId: 1234,
      masterId: 1234,
      title: 'Brand New Album',
      artist: 'Indie Band',
      year: '2026',
      formats: ['Vinyl', 'LP'],
      matchReason: 'artist_title',
    },
  },
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  ...overrides,
});

const renderPanel = () =>
  render(
    <MemoryRouter initialEntries={['/app/notifications']}>
      <Routes>
        <Route path="/app/notifications" element={<NotificationsSettings />} />
        <Route path="/app/settings" element={<div data-testid="settings-page" />} />
        <Route path="/app/album/:itemId" element={<div data-testid="album-page" />} />
      </Routes>
    </MemoryRouter>
  );

describe('NotificationsSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useDiscogsPending).mockReturnValue(emptyDiscogsPending());
  });

  it('shows the empty state when there are no unread notifications', async () => {
    vi.mocked(getNotifications).mockResolvedValue([]);

    renderPanel();

    expect(await screen.findByText('notifications.emptyTitle')).toBeInTheDocument();
  });

  it('navigates to the manual album page when a notification is clicked', async () => {
    vi.mocked(getNotifications).mockResolvedValue([sampleNotification()]);

    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'notifications.openToMatch' }));

    expect(await screen.findByTestId('album-page')).toBeInTheDocument();
  });

  it('dismisses a notification and refreshes the badge count', async () => {
    vi.mocked(getNotifications).mockResolvedValue([sampleNotification()]);
    vi.mocked(dismissNotification).mockResolvedValue(undefined);

    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'notifications.dismiss' }));

    await waitFor(() => {
      expect(dismissNotification).toHaveBeenCalledWith('notif-1', { disableItemChecks: false });
      expect(refreshCount).toHaveBeenCalled();
    });
    expect(await screen.findByText('notifications.emptyTitle')).toBeInTheDocument();
  });

  it('passes disableItemChecks when clicking stop checking', async () => {
    vi.mocked(getNotifications).mockResolvedValue([sampleNotification()]);
    vi.mocked(dismissNotification).mockResolvedValue(undefined);

    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'notifications.stopChecking' }));

    await waitFor(() => {
      expect(dismissNotification).toHaveBeenCalledWith('notif-1', { disableItemChecks: true });
    });
  });

  it('dismisses all notifications when multiple are present', async () => {
    vi.mocked(getNotifications).mockResolvedValue([
      sampleNotification({ _id: 'notif-1', itemId: 'item-1' }),
      sampleNotification({ _id: 'notif-2', itemId: 'item-2' }),
    ]);
    vi.mocked(dismissAllNotifications).mockResolvedValue(2);

    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'notifications.dismissAll' }));

    await waitFor(() => {
      expect(dismissAllNotifications).toHaveBeenCalled();
      expect(refreshCount).toHaveBeenCalled();
    });
  });

  it('centralizes pending Discogs sync changes in the list and navigates to Settings → Discogs on review', async () => {
    vi.mocked(getNotifications).mockResolvedValue([]);
    vi.mocked(useDiscogsPending).mockReturnValue({
      ...emptyDiscogsPending(),
      newOnDiscogs: 3,
      merged: 1,
      flagged: 1,
      wantsNew: 2,
      wantsRemoved: 1,
      count: 8,
      showNotice: true,
    });

    renderPanel();

    const row = await screen.findByTestId('discogs-sync-notification');
    expect(row).toHaveTextContent('"count":8');
    expect(row).toHaveTextContent('"wants":3');
    expect(screen.queryByText('notifications.emptyTitle')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'discogsPending.review' }));

    expect(dismissNotice).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId('settings-page')).toBeInTheDocument();
  });
});
