import React, { useEffect, useRef, useState } from 'react';
import { CircleAlert, Disc3, ExternalLink, HardDrive, ImagePlus, Pencil, RefreshCw, RotateCcw } from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { getPreferences } from '../api/preferences';
import { getCustomFields } from '../api/customFields';
import { dismissNotification, getNotifications } from '../api/notifications';
import { isApiError } from '../api/errors';
import { getRelease } from '../api/discogs';
import {
    getCollectionItem,
    syncItemPrice,
    refreshItemFromDiscogs,
    removeFromCollection,
    ignoreFormatAlert,
    restoreFormatAlert,
    restoreDiscogsAlbum
} from '../api/collection';
import { useTranslation } from 'react-i18next';
import { toastService } from '../utils/toast';
import { stripDiscogsSuffix } from '../utils/formatters';
import type { CollectionItem } from '../types/collection.types';
import type { UserNotification } from '../types/notification.types';
import { getItemValue, getPriceForCondition } from '../utils/itemValue';
import { MEDIA_CONDITIONS, SLEEVE_CONDITIONS } from '../utils/conditions';
import { useCollectionData } from '../hooks/collection/useCollectionData';
import { useNotifications } from '../context/useNotifications';
import { getImageUrl } from '../utils/imageUrl';
import { getFormatVerificationMessage, hasActiveFormatVerificationIssue, hasIgnoredFormatVerificationIssue } from '../utils/formatVerification';
import FormatVerificationBadge from '../components/Common/FormatVerificationBadge';
import FormatColorBadge from '../components/Common/FormatColorBadge';
import CustomFieldsEditor from '../components/Common/CustomFieldsEditor';
import LabelLink from '../components/Common/LabelLink';
import FieldRow from '../components/Common/FieldRow';
import Tracklist from '../components/Common/Tracklist';
import ReleaseLinks from '../components/Common/ReleaseLinks';
import BackButton from '../components/Common/BackButton';
import ManualAlbumEditModal from '../components/Modal/ManualAlbumEditModal';
import LinkDiscogsModal from '../components/Modal/LinkDiscogsModal';
import AlbumPriceHistoryChart from '../components/Price/AlbumPriceHistoryChart';
import { useItemPriceHistory } from '../hooks/collection/useItemPriceHistory';
import { useCurrency } from '../hooks/useCurrency';

interface AlbumDetailLocationState {
    backTo?: string;
}

const AlbumDetailPage: React.FC = () => {
    const { itemId } = useParams<{ itemId: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const { t } = useTranslation();
    const { refreshCollection } = useCollectionData();
    const { refresh: refreshNotifications } = useNotifications();
    const [item, setItem] = useState<CollectionItem | null>(null);
    const [matchNotification, setMatchNotification] = useState<UserNotification | null>(null);
    const [isDismissingMatch, setIsDismissingMatch] = useState(false);
    const [isLinkingDiscogs, setIsLinkingDiscogs] = useState(false);
    const [loading, setLoading] = useState(true);
    const [conditionGradingEnabled, setConditionGradingEnabled] = useState(false);
    const [isSyncingPrice, setIsSyncingPrice] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isOpeningRematch, setIsOpeningRematch] = useState(false);
    const [isIgnoringFormatAlert, setIsIgnoringFormatAlert] = useState(false);
    const [isRestoringFormatAlert, setIsRestoringFormatAlert] = useState(false);
    // Adding a Discogs album lands here with ?edit=discogs. Keep the intent for
    // this visit only; the URL flag is consumed below. The edit form opens only
    // when there are custom fields to fill in, otherwise the detail view stays.
    const shouldOpenEditOnLoad = useRef(
        new URLSearchParams(location.search).get('edit') === 'discogs'
    );
    const [isEditingManual, setIsEditingManual] = useState(false);
    const [isEditingDiscogs, setIsEditingDiscogs] = useState(false);
    const [isRestoringDiscogs, setIsRestoringDiscogs] = useState(false);
    const { formatValue } = useCurrency();
    const backTarget = (location.state as AlbumDetailLocationState | null)?.backTo || '/app/collection';
    const isPriceHistoryEligible = Boolean(
        item &&
        !item.album.isManual &&
        item.album.discogsId &&
        !(item.manualValue != null && item.manualValue > 0)
    );
    const {
        history: priceHistory,
        isLoading: isPriceHistoryLoading,
        reload: reloadPriceHistory,
    } = useItemPriceHistory(item?._id, isPriceHistoryEligible);

    useEffect(() => {
        if (itemId) {
            fetchData(itemId);
        }
    }, [itemId]);

    useEffect(() => {
        window.scrollTo(0, 0);
    }, [itemId]);

    useEffect(() => {
        if (!shouldOpenEditOnLoad.current) return;
        // Consume the flag: a reload or a later visit must not reopen the form.
        navigate(location.pathname, { replace: true, state: location.state });
    }, [navigate, location.pathname, location.state]);

    useEffect(() => {
        if (item) {
            setLoading(false);
        }
    }, [item]);

    const fetchData = async (id: string) => {
        try {
            const [itemRes, prefs, customFields] = await Promise.all([
                getCollectionItem(id),
                getPreferences(),
                shouldOpenEditOnLoad.current
                    // A failed lookup must not lose the album or force the edit form.
                    ? getCustomFields().catch(() => [])
                    : Promise.resolve([]),
            ]);
            setItem(itemRes);
            setConditionGradingEnabled(prefs.enableConditionGrading || false);
            if (itemRes.album.isManual) {
                getNotifications(id)
                    .then((list) => setMatchNotification(list.find((n) => n.type === 'manual_album_match') ?? null))
                    .catch(() => setMatchNotification(null));
            } else {
                setMatchNotification(null);
            }
            if (shouldOpenEditOnLoad.current && customFields.length > 0) {
                setIsEditingDiscogs(true);
            }
        } catch (error) {
            console.error('Failed to fetch collection item:', error);
            setLoading(false);
        }
    };

    const conditionLabel = (value?: string | null) => {
        if (!value) return t('condition.grades.none');
        const grade = [...MEDIA_CONDITIONS, ...SLEEVE_CONDITIONS].find((option) => option.value === value);
        return grade ? t(grade.labelKey) : value;
    };

    const syncPrice = async () => {
        if (!item) return;
        setIsSyncingPrice(true);
        try {
            const updated = await syncItemPrice(item._id);
            setItem({ ...item, priceCache: updated.priceCache });
            void reloadPriceHistory();
            toastService.success(t('album.priceUpdated'));
        } catch (error) {
            console.error('Failed to sync price:', error);
            if (isApiError(error) && error.status === 404) {
               toastService.error(t('album.priceUnavailable'));
            } else {
               toastService.error(t('album.failedSyncPrice'));
            }
        } finally {
            setIsSyncingPrice(false);
        }
    };

    const refreshFromDiscogs = async () => {
        if (!item) return;
        if (item.locallyModified && !confirm(t('album.confirmDiscardLocalEdits'))) {
            return;
        }
        setIsRefreshing(true);
        try {
            const { item: updated, changed } = await refreshItemFromDiscogs(item._id);
            setItem(updated);
            if (changed.length > 0) {
                void refreshCollection({ silent: true });
                toastService.success(t('album.refreshed'));
            } else {
                toastService.success(t('album.alreadyUpToDate'));
            }
        } catch (error) {
            console.error('Failed to refresh from Discogs:', error);
            toastService.error(t('album.failedRefresh'));
        } finally {
            setIsRefreshing(false);
        }
    };

    const handleDelete = async () => {
        if (!confirm(t('album.confirmDelete'))) {
            return;
        }

        try {
            await removeFromCollection(item!._id);
            // The collection context lives above the router (PrivateLayout), so
            // its state survives navigation. Without a refresh the item stays
            // visible in the collection table after going back to /app.
            await refreshCollection({ silent: true });
            void refreshNotifications();
            toastService.success(t('album.removed'));
            navigate('/app');
        } catch (error) {
            console.error('Failed to delete album:', error);
            toastService.error(t('album.failedRemove'));
        }
    };

    const handleOpenRematchVersions = async () => {
        if (!item?.album.discogsId) {
            toastService.error(t('rematch.noMainRelease'));
            return;
        }

        // Rematching replaces the edition: local edits to the old one would be lost.
        if (item.locallyModified && !confirm(t('album.confirmDiscardLocalEditsRematch'))) {
            return;
        }

        setIsOpeningRematch(true);
        try {
            const release = await getRelease(item.album.discogsId);

            const masterId = release.master_id;

            if (masterId) {
                navigate(`/app/master/${masterId}?rematchItemId=${item._id}&format=${encodeURIComponent(item.format.name)}`);
                return;
            }

            navigate(`/app/release/${item.album.discogsId}`);
        } catch (error) {
            console.error('Failed to open rematch versions:', error);
            toastService.error(t('versions.errorLoadingVersions'));
        } finally {
            setIsOpeningRematch(false);
        }
    };

    const handleOpenSuggestedMatch = () => {
        if (!item || !matchNotification) return;
        const { candidate } = matchNotification.payload;
        const formatParam = encodeURIComponent(item.format.name);
        const masterId = candidate.masterId ?? (candidate.discogsType === 'master' ? candidate.discogsId : undefined);
        if (masterId) {
            navigate(`/app/master/${masterId}?rematchItemId=${item._id}&format=${formatParam}`);
            return;
        }
        navigate(`/app/release/${candidate.discogsId}?rematchItemId=${item._id}&format=${formatParam}`);
    };

    const handleDismissSuggestedMatch = async (disableItemChecks = false) => {
        if (!matchNotification) return;
        setIsDismissingMatch(true);
        try {
            await dismissNotification(matchNotification._id, { disableItemChecks });
            setMatchNotification(null);
            await refreshNotifications();
            toastService.success(
                t(disableItemChecks ? 'notifications.disabledChecksSuccess' : 'notifications.dismissedSuccess')
            );
        } catch (error) {
            console.error('Failed to dismiss match notification:', error);
            toastService.error(t('notifications.dismissFailed'));
        } finally {
            setIsDismissingMatch(false);
        }
    };

    const handleBack = () => {
        navigate(backTarget, {
            state: { restoreCollectionScroll: backTarget === '/app/collection' }
        });
    };

    if (loading) {
        return (
            <div className="flex justify-center items-center min-h-screen">
                <span className="loading loading-spinner loading-lg"></span>
            </div>
        );
    }

    if (!item) {
        return (
            <div className="p-8">
                <div className="alert alert-error">
                    <span>{t('album.notFound')}</span>
                </div>
            </div>
        );
    }

    // Get data from MongoDB (item.album)
    const album = item.album;
    const tracklist = album.tracklist || [];
    const labels = album.labels || [];
    const genres = album.genres || [];
    const styles = album.styles || [];
    const hasActiveFormatIssue = hasActiveFormatVerificationIssue(item.formatVerification);
    const hasIgnoredFormatIssue = hasIgnoredFormatVerificationIssue(item.formatVerification);

    const handleIgnoreFormatAlert = async () => {
        if (!item || !hasActiveFormatIssue) {
            return;
        }

        setIsIgnoringFormatAlert(true);
        try {
            setItem(await ignoreFormatAlert(item._id));
            await refreshCollection();
            toastService.success(t('formatVerification.ignoreSuccess'));
        } catch (error) {
            console.error('Failed to ignore format alert:', error);
            toastService.error(t('formatVerification.ignoreError'));
        } finally {
            setIsIgnoringFormatAlert(false);
        }
    };

    const handleRestoreFormatAlert = async () => {
        if (!item || !hasIgnoredFormatIssue) {
            return;
        }

        setIsRestoringFormatAlert(true);
        try {
            setItem(await restoreFormatAlert(item._id));
            await refreshCollection();
            toastService.success(t('formatVerification.undoSuccess'));
        } catch (error) {
            console.error('Failed to restore format alert:', error);
            toastService.error(t('formatVerification.undoError'));
        } finally {
            setIsRestoringFormatAlert(false);
        }
    };

    const handleAlbumSaved = (updated: CollectionItem) => {
        setItem(updated);
        setIsEditingManual(false);
        setIsEditingDiscogs(false);
        void reloadPriceHistory();
        void refreshCollection({ silent: true });
    };

    const handleRestoreDiscogs = async () => {
        if (!item || !confirm(t('album.confirmRestoreDiscogs'))) {
            return;
        }

        setIsRestoringDiscogs(true);
        try {
            const { item: updated, restored } = await restoreDiscogsAlbum(item._id);
            setItem(updated);
            void refreshCollection({ silent: true });
            toastService.success(restored ? t('album.restoreDiscogsSuccess') : t('album.noLocalEdits'));
        } catch (error) {
            console.error('Failed to restore Discogs data:', error);
            toastService.error(t('album.restoreDiscogsFailed'));
        } finally {
            setIsRestoringDiscogs(false);
        }
    };

    return (
        <div className="max-w-6xl mx-auto p-4">
            <BackButton onClick={handleBack} />

            {/* Dossier */}
            <div className="flex flex-col lg:flex-row gap-8 sm:border sm:border-base-300 sm:p-6">
                {/* Cover column */}
                <div className="shrink-0 lg:w-60 min-w-0 flex flex-col gap-4">
                    <img
                        src={getImageUrl(album.cover_image || '/placeholder-album.svg')}
                        alt={album.title}
                        className="w-full aspect-square object-cover border border-base-300"
                    />

                    {album.isManual && (
                        <button
                            type="button"
                            onClick={() => setIsEditingManual(true)}
                            className="btn btn-sm btn-outline gap-2"
                        >
                            <ImagePlus size={14} />
                            {album.cover_image ? t('album.changeCover') : t('album.addCover')}
                        </button>
                    )}

                    <div className="flex gap-2">
                        <ReleaseLinks discogsId={album.discogsId} artist={album.artist} title={album.title} />
                        {album.discogsId && (
                            <button
                                onClick={refreshFromDiscogs}
                                disabled={isRefreshing}
                                className="btn btn-sm btn-square tooltip tooltip-top tooltip-end"
                                data-tip={t('album.refreshFromDiscogs')}
                                aria-label={t('album.refreshFromDiscogs')}
                            >
                                <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
                            </button>
                        )}
                    </div>

                    {conditionGradingEnabled && (
                        <div className="flex gap-2">
                            <div className="flex-1 min-w-0 flex flex-col">
                                <span className="block text-[0.65rem] font-semibold uppercase tracking-wide text-base-content/60 mb-0.5 leading-tight min-h-[1.7rem]">
                                    {t('condition.media')}
                                </span>
                                <div className="input input-sm w-full flex items-center text-sm overflow-hidden">
                                    <span className="truncate">{conditionLabel(item.mediaCondition)}</span>
                                </div>
                            </div>
                            <div className="flex-1 min-w-0 flex flex-col">
                                <span className="block text-[0.65rem] font-semibold uppercase tracking-wide text-base-content/60 mb-0.5 leading-tight min-h-[1.7rem]">
                                    {t('condition.sleeve')}
                                </span>
                                <div className="input input-sm w-full flex items-center text-sm overflow-hidden">
                                    <span className="truncate">{conditionLabel(item.sleeveCondition)}</span>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Info column */}
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-semibold uppercase tracking-wide text-base-content/60">{item.format.name}</span>
                        <FormatVerificationBadge verification={item.formatVerification} />
                    </div>
                    {hasIgnoredFormatIssue && (
                        <div className="flex items-center gap-2 text-xs text-base-content/60 mb-2">
                            <span>{t('formatVerification.ignoredLabel')}</span>
                            <button
                                onClick={handleRestoreFormatAlert}
                                className={`btn btn-ghost btn-xs min-h-0 h-auto px-1 normal-case ${isRestoringFormatAlert ? 'loading' : ''}`}
                                disabled={isRestoringFormatAlert}
                            >
                                {t('formatVerification.undoAction')}
                            </button>
                        </div>
                    )}

                    <h1 className="text-4xl md:text-5xl font-bold mb-2 wrap-break-word">{album.title}</h1>
                    <h2 className="text-2xl md:text-3xl text-base-content/70 mb-3 wrap-break-word">{stripDiscogsSuffix(album.artist)}</h2>

                    {(item.format.text || (item.format.descriptions && item.format.descriptions.length > 0)) && (
                        <div className="flex flex-wrap gap-2 mb-4">
                            {item.format.text && (
                                <FormatColorBadge text={item.format.text} className="badge-lg min-h-6 py-1" />
                            )}
                            {item.format.descriptions?.map((desc, index) => (
                                <FormatColorBadge key={index} text={desc} className="badge-lg min-h-6 py-1" />
                            ))}
                        </div>
                    )}

                    {album.isManual && matchNotification && (() => {
                        const { candidate } = matchNotification.payload;
                        const discogsUrl = candidate.discogsType === 'master'
                            ? `https://www.discogs.com/master/${candidate.discogsId}`
                            : `https://www.discogs.com/release/${candidate.discogsId}`;
                        const meta = [
                            candidate.year,
                            candidate.formats?.slice(0, 2).join(', '),
                            candidate.catno,
                        ].filter(Boolean).join(' · ');

                        return (
                            <div
                                className="rounded-box border border-info/50 bg-base-200 px-3 py-2.5 mb-4"
                                data-testid="manual-match-banner"
                            >
                                <div className="flex items-start gap-2.5">
                                    <Disc3 size={18} className="text-info mt-0.5 shrink-0" />
                                    <div className="flex-1 min-w-0">
                                        <p className="font-semibold text-sm leading-snug">{t('notifications.albumBannerTitle')}</p>
                                        <p className="text-xs text-base-content/75 mt-0.5 wrap-break-word">
                                            {candidate.artist} — {candidate.title}
                                            {meta && <span> · {meta}</span>}
                                        </p>
                                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={handleOpenSuggestedMatch}
                                                className="btn btn-xs sm:btn-sm btn-primary"
                                            >
                                                {t('notifications.matchNow')}
                                            </button>
                                            <a
                                                href={discogsUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="btn btn-xs sm:btn-sm btn-outline bg-base-100 gap-1"
                                            >
                                                <ExternalLink size={13} />
                                                {t('discogsCheck.openOnDiscogs')}
                                            </a>
                                            <button
                                                type="button"
                                                onClick={() => void handleDismissSuggestedMatch(false)}
                                                className="btn btn-xs sm:btn-sm btn-outline bg-base-100"
                                                disabled={isDismissingMatch}
                                            >
                                                {t('notifications.dismiss')}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {hasActiveFormatIssue && item.formatVerification && (
                        <div className={`alert mb-4 items-start ${item.formatVerification.status === 'mismatch' ? 'alert-error' : 'alert-warning'}`}>
                            <CircleAlert size={18} className="mt-0.5 shrink-0" />
                            <div className="flex-1 min-w-0">
                                <p className="wrap-break-word">{getFormatVerificationMessage(item.formatVerification, t)}</p>
                                <div className="mt-3">
                                    <button
                                        onClick={handleIgnoreFormatAlert}
                                        className={`btn btn-sm btn-outline bg-base-100 ${isIgnoringFormatAlert ? 'loading' : ''}`}
                                        disabled={isIgnoringFormatAlert}
                                    >
                                        {t('formatVerification.ignoreAction')}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="mb-5">
                        {labels.length > 0 && (
                            <FieldRow label={t('album.label')}>
                                <LabelLink label={labels[0]} />
                                {labels[0].catno && labels[0].catno !== 'none' && (
                                    <span className="text-base-content/50 wrap-anywhere">· {labels[0].catno}</span>
                                )}
                            </FieldRow>
                        )}
                        <FieldRow label={t('common.year')}>{album.year || '—'}</FieldRow>
                        {genres.length > 0 && (
                            <FieldRow label={t('album.genres')}>{genres.join(' · ')}</FieldRow>
                        )}
                        {styles.length > 0 && (
                            <FieldRow label={t('album.styles')}>{styles.join(' · ')}</FieldRow>
                        )}
                        <CustomFieldsEditor
                            itemId={item._id}
                            values={item.customFields}
                            onUpdate={(customFields) => setItem((prev) => (prev ? { ...prev, customFields } : null))}
                            readOnly
                        />
                        <FieldRow label={t('collection.added')}>
                            {new Date(item.addedAt).toLocaleDateString()}
                        </FieldRow>
                        {(() => {
                            const val = getItemValue(item);
                            const isManual = Boolean(album.isManual);
                            // A value typed in by hand replaces the Discogs price, so say so on Discogs albums too.
                            const showsManualValue = isManual || (item.manualValue != null && item.manualValue > 0);
                            // The Discogs price keeps refreshing under a manual value, so show it: the manual
                            // value can go stale, and clearing it brings the Discogs price back.
                            const discogsPrice = showsManualValue && !isManual && item.priceCache
                                ? getPriceForCondition(item.priceCache, item.mediaCondition)
                                : 0;
                            const gradeLabel = item.mediaCondition || 'VG+';
                            const lastUpdated = item.priceCache?.updatedAt
                                ? new Date(item.priceCache.updatedAt).toLocaleString(undefined, {
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })
                                : null;

                            return (
                                <FieldRow label={t('stats.value')}>
                                    <span className={`font-mono text-xl font-bold tabular-nums ${val > 0 ? '' : 'text-base-content/30'}`}>
                                        {val > 0 ? formatValue(val) : 'N/A'}
                                    </span>
                                    {!isManual && (
                                        <button
                                            onClick={syncPrice}
                                            disabled={isSyncingPrice}
                                            className="btn btn-ghost btn-xs btn-circle tooltip tooltip-top tooltip-end"
                                            data-tip={t('album.syncPrice')}
                                        >
                                            <RefreshCw size={13} className={isSyncingPrice ? 'animate-spin' : ''} />
                                        </button>
                                    )}
                                    <span className="text-xs text-base-content/50">
                                        {showsManualValue
                                            ? <>
                                                {t('album.manualValue')}
                                                {discogsPrice > 0 && (
                                                    <span className="opacity-70"> · {t('album.discogsPrice')} {formatValue(discogsPrice)}</span>
                                                )}
                                            </>
                                            : <>{gradeLabel} {lastUpdated && <span className="opacity-70">· {lastUpdated}</span>}</>}
                                    </span>
                                </FieldRow>
                            );
                        })()}
                    </div>

                    <Tracklist tracks={tracklist} />

                    <div className="flex flex-wrap gap-3">
                        {album.isManual && (
                            <button
                                onClick={() => setIsEditingManual(true)}
                                className="btn btn-outline gap-1"
                                title={t('album.editManual')}
                            >
                                <Pencil size={18} />
                                {t('common.edit')}
                            </button>
                        )}
                        {album.isManual && (
                            <button
                                onClick={() => setIsLinkingDiscogs(true)}
                                className="btn btn-warning btn-outline gap-1"
                                title={t('album.linkToDiscogs')}
                            >
                                <Disc3 size={18} />
                                {t('album.linkToDiscogs')}
                            </button>
                        )}
                        {!album.isManual && (
                            <button
                                onClick={() => setIsEditingDiscogs(true)}
                                className="btn btn-outline gap-1"
                                title={t('album.editDiscogs')}
                            >
                                <Pencil size={18} />
                                {t('common.edit')}
                            </button>
                        )}
                        {!album.isManual && (
                            <button
                                onClick={handleOpenRematchVersions}
                                className={`btn btn-warning btn-outline ${isOpeningRematch ? 'loading' : ''}`}
                                title={t('album.rematch')}
                                disabled={isOpeningRematch}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                </svg>
                                {t('album.rematch')}
                            </button>
                        )}
                        {!album.isManual && item.locallyModified && (
                            <button
                                onClick={handleRestoreDiscogs}
                                className={`btn btn-ghost gap-1 text-base-content/60 ${isRestoringDiscogs ? 'loading' : ''}`}
                                title={t('album.restoreDiscogsHint')}
                                disabled={isRestoringDiscogs}
                            >
                                {!isRestoringDiscogs && <RotateCcw size={16} />}
                                {t('album.restoreDiscogs')}
                            </button>
                        )}
                        {/* Discreet sign that this copy was edited by hand. */}
                        {item.locallyModified && (
                            <span
                                className="self-center tooltip tooltip-top tooltip-end"
                                data-tip={t('album.locallyModifiedHint')}
                            >
                                <HardDrive
                                    size={16}
                                    className="text-base-content/40"
                                    aria-label={t('album.locallyModifiedHint')}
                                />
                            </span>
                        )}
                        <button onClick={handleDelete} className="btn btn-error btn-outline" title="Remove from collection">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                            {t('common.delete')}
                        </button>
                    </div>
                </div>
            </div>

            {isPriceHistoryEligible && (
                <AlbumPriceHistoryChart
                    history={priceHistory}
                    isLoading={isPriceHistoryLoading}
                />
            )}

            {isEditingManual && (
                <ManualAlbumEditModal
                    item={item}
                    showConditions={conditionGradingEnabled}
                    onClose={() => setIsEditingManual(false)}
                    onSaved={handleAlbumSaved}
                />
            )}

            {isEditingDiscogs && (
                <ManualAlbumEditModal
                    item={item}
                    mode="discogs"
                    showConditions={conditionGradingEnabled}
                    onClose={() => setIsEditingDiscogs(false)}
                    onSaved={handleAlbumSaved}
                />
            )}

            {isLinkingDiscogs && (
                <LinkDiscogsModal
                    item={item}
                    onClose={() => setIsLinkingDiscogs(false)}
                />
            )}
        </div>
    );
};

export default AlbumDetailPage;
