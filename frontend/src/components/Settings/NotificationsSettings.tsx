import React, { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, Disc3, ExternalLink, X } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { dismissAllNotifications, dismissNotification, getNotifications } from '../../api/notifications';
import { useNotifications } from '../../context/useNotifications';
import type { UserNotification } from '../../types/notification.types';
import { toastService } from '../../utils/toast';
import EmptyState from '../Common/EmptyState';

/** Build the external Discogs URL for a master or release candidate. */
function discogsCandidateUrl(notification: UserNotification): string {
  const { discogsType, discogsId } = notification.payload.candidate;
  return discogsType === 'master'
    ? `https://www.discogs.com/master/${discogsId}`
    : `https://www.discogs.com/release/${discogsId}`;
}

/**
 * Settings → Notifications panel.
 * Lists unread notifications (currently Discogs matches found for manual albums). Clicking a
 * notification opens the manual album's page so the user can rematch it; dismissing hides the
 * suggestion and prevents the weekly check from repeating it.
 */
const NotificationsSettings: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { refresh: refreshCount } = useNotifications();
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dismissingAll, setDismissingAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      setNotifications(await getNotifications());
    } catch (error) {
      console.error('Failed to fetch notifications:', error);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleOpenAlbum = (itemId: string) => {
    navigate(`/app/album/${itemId}`, { state: { backTo: '/app/settings?section=notifications' } });
  };

  const handleDismiss = async (notificationId: string, disableItemChecks = false) => {
    setBusyId(notificationId);
    try {
      await dismissNotification(notificationId, { disableItemChecks });
      setNotifications((prev) => prev.filter((n) => n._id !== notificationId));
      await refreshCount();
      toastService.success(
        t(disableItemChecks ? 'notifications.disabledChecksSuccess' : 'notifications.dismissedSuccess')
      );
    } catch (error) {
      console.error('Failed to dismiss notification:', error);
      toastService.error(t('notifications.dismissFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissAll = async () => {
    setDismissingAll(true);
    try {
      await dismissAllNotifications();
      setNotifications([]);
      await refreshCount();
      toastService.success(t('notifications.dismissAllSuccess'));
    } catch (error) {
      console.error('Failed to dismiss all notifications:', error);
      toastService.error(t('notifications.dismissFailed'));
    } finally {
      setDismissingAll(false);
    }
  };

  return (
    <div className="card bg-base-200 shadow-card">
      <div className="card-body">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="card-title flex items-center gap-2">
              <Bell size={20} />
              {t('notifications.title')}
            </h2>
            <p className="text-sm text-base-content/70 mt-1">{t('notifications.description')}</p>
          </div>
          {notifications.length > 1 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={dismissingAll || busyId !== null}
              onClick={() => void handleDismissAll()}
            >
              {dismissingAll && <span className="loading loading-spinner loading-xs" />}
              {t('notifications.dismissAll')}
            </button>
          )}
        </div>

        {loading && (
          <div className="flex justify-center py-8">
            <span className="loading loading-spinner loading-md" />
          </div>
        )}

        {!loading && loadError && (
          <div role="alert" className="alert alert-error text-sm mt-2">
            <span className="flex-1">{t('notifications.loadFailed')}</span>
            <button type="button" className="btn btn-sm" onClick={() => void load()}>
              {t('errors.retry')}
            </button>
          </div>
        )}

        {!loading && !loadError && notifications.length === 0 && (
          <EmptyState
            icon={Bell}
            title={t('notifications.emptyTitle')}
            description={t('notifications.emptyDescription')}
          />
        )}

        {!loading && !loadError && notifications.length > 0 && (
          <ul className="divide-y divide-base-300 mt-2">
            {notifications.map((notification) => {
              const { albumArtist, albumTitle, albumFormat, candidate } = notification.payload;
              const isBusy = busyId === notification._id || dismissingAll;
              const candidateMeta = [
                candidate.year,
                candidate.formats?.slice(0, 2).join(', '),
                candidate.catno,
              ].filter(Boolean).join(' · ');

              return (
                <li key={notification._id} className="py-3 first:pt-1 last:pb-1">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleOpenAlbum(notification.itemId)}
                      className="flex items-center gap-3 text-left flex-1 min-w-0 group cursor-pointer"
                    >
                      <img
                        src={candidate.thumb || '/placeholder-album.svg'}
                        alt={candidate.title}
                        className="w-14 h-14 object-cover rounded border border-base-300 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                          <Disc3 size={13} className="shrink-0" />
                          <span>{t('notifications.manualMatchLabel')}</span>
                        </div>
                        <p className="font-medium truncate group-hover:text-primary transition-colors">
                          {albumArtist} — {albumTitle}
                          {albumFormat && (
                            <span className="text-xs font-normal text-base-content/60"> · {albumFormat}</span>
                          )}
                        </p>
                        <p className="text-xs text-base-content/70 truncate">
                          {t('notifications.foundOnDiscogs', {
                            artist: candidate.artist,
                            title: candidate.title,
                          })}
                          {candidateMeta && ` · ${candidateMeta}`}
                        </p>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <a
                        href={discogsCandidateUrl(notification)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-ghost btn-xs btn-square"
                        title={t('discogsCheck.openOnDiscogs')}
                        aria-label={t('discogsCheck.openOnDiscogs')}
                      >
                        <ExternalLink size={14} />
                      </a>
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        disabled={isBusy}
                        onClick={() => handleOpenAlbum(notification.itemId)}
                      >
                        {t('notifications.openToMatch')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        disabled={isBusy}
                        onClick={() => void handleDismiss(notification._id, false)}
                        title={t('notifications.dismiss')}
                      >
                        <X size={14} />
                        {t('notifications.dismiss')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs text-base-content/60"
                        disabled={isBusy}
                        onClick={() => void handleDismiss(notification._id, true)}
                        title={t('notifications.stopCheckingHint')}
                      >
                        <BellOff size={13} />
                        {t('notifications.stopChecking')}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

export default NotificationsSettings;
