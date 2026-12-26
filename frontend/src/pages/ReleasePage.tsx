import React, { useEffect, useState } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router';
import { Layers } from 'lucide-react';
import { getRelease } from '../api/discogs';
import { addToCollection as apiAddToCollection, rematchAlbum } from '../api/collection';
import { isApiError, isRateLimitError } from '../api/errors';
import { getPreferences } from '../api/preferences';
import { useCollectionData } from '../hooks/collection/useCollectionData';
import { useNotifications } from '../context/useNotifications';
import { useReleasePrice } from '../hooks/useReleasePrice';
import { useTranslation } from 'react-i18next';
import { toastService } from '../utils/toast';
import { formatReleaseDate, stripDiscogsSuffix } from '../utils/formatters';
import { type AlbumDetails, type FormatDetails } from '../types/album.types';
import ConfirmAddModal from '../components/Modal/ConfirmAddModal';
import BackButton from '../components/Common/BackButton';
import FieldRow from '../components/Common/FieldRow';
import LabelLink from '../components/Common/LabelLink';
import Tracklist from '../components/Common/Tracklist';
import ReleaseLinks from '../components/Common/ReleaseLinks';
import OwnedBadge from '../components/Common/OwnedBadge';
import OwnedCopiesNotice from '../components/Common/OwnedCopiesNotice';
import { useOwnership } from '../hooks/useOwnership';
import { useWantRemovalOffer } from '../hooks/useWantRemovalOffer';
import { matchRelease, ownsFormat } from '../utils/ownership';
import WantlistButton from '../components/Wantlist/WantlistButton';
import PageLoadError from '../components/Common/PageLoadError';
import { getImageUrl } from '../utils/imageUrl';
import { getFormatButtonStyle } from '../utils/formatColors';

const ReleasePage: React.FC = () => {
    const { releaseId } = useParams<{ releaseId: string }>();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { t, i18n } = useTranslation();
    const { refreshCollection } = useCollectionData();
    const { refresh: refreshNotifications } = useNotifications();
    const rematchItemId = searchParams.get('rematchItemId');
    const requestedFormat = searchParams.get('format');
    const isRematchMode = Boolean(rematchItemId);
    const owned = useOwnership();
    const { offerWantRemoval, removeWantModal } = useWantRemovalOffer();
    const [albumDetails, setAlbumDetails] = useState<AlbumDetails | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [loadError, setLoadError] = useState<unknown>(null);
    /** Bumped by the retry button to re-run the fetch effect. */
    const [retryCount, setRetryCount] = useState<number>(0);
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

    // Condition grading is offered inside the confirmation modal
    const [conditionGradingEnabled, setConditionGradingEnabled] = useState<boolean>(false);

    // Confirmation modal state
    const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
    const [confirmFormat, setConfirmFormat] = useState<FormatDetails | null>(null);

    useEffect(() => {
        const fetchData = async () => {
            if (!releaseId) return;
            setIsLoading(true);
            setLoadError(null);
            try {
                // Fetch release details and user preferences in parallel
                const [release, prefs] = await Promise.all([
                    getRelease(releaseId),
                    getPreferences()
                ]);
                setAlbumDetails(release);
                setConditionGradingEnabled(prefs.enableConditionGrading || false);
            } catch (error) {
                console.error('Error loading release details:', error);
                setLoadError(error);
            } finally {
                setIsLoading(false);
            }
        };
        fetchData();
    }, [releaseId, retryCount]);

    /**
     * Priced only once a format is picked, and the add that follows reuses that
     * lookup.
     */
    const { price, isLoading: isPriceLoading } = useReleasePrice(
        showConfirmModal ? albumDetails?.discogsId ?? null : null
    );

    const handleRematch = async (format: FormatDetails) => {
        if (!albumDetails || !rematchItemId) return;
        setIsSubmitting(true);
        try {
            await rematchAlbum(rematchItemId, { newDiscogsId: albumDetails.discogsId, format });
            toastService.success(t('rematch.success'));
            void refreshCollection({ silent: true });
            void refreshNotifications();
            navigate(`/app/album/${rematchItemId}`, {
                replace: true,
                state: { backTo: '/app/collection' }
            });
        } catch (err) {
            console.error('Rematch failed:', err);
            const message = isApiError(err) ? err.serverMessage : undefined;
            toastService.error(message || t('rematch.failed'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleFormatClick = (format: FormatDetails) => {
        if (isRematchMode) {
            void handleRematch(format);
            return;
        }
        setConfirmFormat(format);
        setShowConfirmModal(true);
    };

    const handleConfirmAdd = (mediaCondition: string | null, sleeveCondition: string | null) => {
        setShowConfirmModal(false);
        if (confirmFormat) {
            addToCollection(confirmFormat, mediaCondition, sleeveCondition);
        }
        setConfirmFormat(null);
    };

    const handleConfirmCancel = () => {
        setShowConfirmModal(false);
        setConfirmFormat(null);
    };

    const addToCollection = async (
        format: FormatDetails,
        mediaCondition: string | null,
        sleeveCondition: string | null
    ) => {
        if (!albumDetails) return;
        setIsSubmitting(true);
        try {
            const { item } = await apiAddToCollection({
                ...albumDetails,
                format,
                mediaCondition,
                sleeveCondition
            });
            toastService.success(t('common.addedSuccess', { title: albumDetails.title }));
            void refreshCollection({ silent: true });
            // Ask before leaving the page, which would take the question with it.
            await offerWantRemoval(albumDetails.discogsId, albumDetails.title);
            // Open the edit form immediately: new Discogs albums often need
            // custom fields or small corrections before they are filed away.
            navigate(`/app/album/${item._id}?edit=discogs`);
        } catch (err) {
            const message = isApiError(err) ? err.serverMessage : undefined;
            toastService.error(message || t('common.error'));
        } finally {
            setIsSubmitting(false);
        }
    };

    if (isLoading) {
        return (
            <div className="flex justify-center items-center min-h-screen">
                <span className="loading loading-spinner loading-lg"></span>
            </div>
        );
    }

    if (loadError) {
        return (
            <PageLoadError
                isRateLimited={isRateLimitError(loadError)}
                message={t('release.errorLoading')}
                onRetry={() => setRetryCount(c => c + 1)}
            />
        );
    }

    if (!albumDetails) {
        return <div className="text-center p-8">{t('release.noData')}</div>;
    }

    const formats = albumDetails.availableFormats || [];
    const labels = (albumDetails.labels || []).filter(label => label.name);
    const genres = albumDetails.genres || [];
    const styles = albumDetails.styles || [];
    // What the collection already holds: copies of this very release (by Discogs id), and other pressings of the
    // album (by master, or by artist and title as a guess). The server refuses a second copy in the same format, so those are marked.
    const ownedCopies = owned.isReady
        ? matchRelease(
            owned.index, albumDetails.discogsId, stripDiscogsSuffix(albumDetails.artist), albumDetails.title,
            (albumDetails.availableFormats ?? []).flatMap(f => [f.name, ...(f.descriptions ?? [])]),
            albumDetails.master_id
        )
        : { exact: [], others: [] };
    // Discogs' "released" is the exact date; "year" is all that is known for some releases.
    const released = (albumDetails.released && formatReleaseDate(albumDetails.released, i18n.language)) || albumDetails.year;

    return (
        <div className="p-4 md:p-8">
            <BackButton className="max-w-4xl mx-auto" />

            <div className="flex flex-col md:flex-row gap-8 max-w-4xl mx-auto">

                {/* Cover Image */}
                <div className="md:w-1/3 lg:w-1/4 shrink-0">
                    {albumDetails.cover_image && (
                        <img
                            src={getImageUrl(albumDetails.cover_image)}
                            alt={`Cover of ${albumDetails.title}`}
                            className="w-full h-auto object-cover rounded-box shadow-card"
                        />
                    )}

                    <div className="flex gap-2 mt-4">
                        <ReleaseLinks
                            discogsId={albumDetails.discogsId}
                            artist={stripDiscogsSuffix(albumDetails.artist)}
                            title={albumDetails.title}
                        />
                    </div>
                </div>

                {/* Album Info */}
                <div className="flex-1 min-w-0">
                    <h1 className="text-3xl font-bold">{albumDetails.title}</h1>
                    <p className="text-xl text-base-content/70 mt-2">{stripDiscogsSuffix(albumDetails.artist)}</p>

                    <div className="mt-4" data-testid="release-details">
                        {labels.length > 0 && (
                            <FieldRow label={t('album.label')}>
                                {labels.map((label, index) => (
                                    <span key={index} className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0 max-w-full">
                                        <LabelLink label={label} />
                                        {label.catno && label.catno !== 'none' && (
                                            <span className="text-base-content/50 wrap-anywhere">· {label.catno}</span>
                                        )}
                                    </span>
                                ))}
                            </FieldRow>
                        )}
                        {albumDetails.country && <FieldRow label={t('album.country')}>{albumDetails.country}</FieldRow>}
                        <FieldRow label={t('album.released')}>{released || '—'}</FieldRow>
                        {genres.length > 0 && <FieldRow label={t('album.genres')}>{genres.join(' · ')}</FieldRow>}
                        {styles.length > 0 && <FieldRow label={t('album.styles')}>{styles.join(' · ')}</FieldRow>}
                    </div>

                    {isRematchMode && (
                        <div className="alert bg-base-200/50 border border-base-300 shadow-panel py-3 mt-4" data-testid="rematch-banner">
                            <div>
                                <h3 className="font-bold">{t('rematch.title')}</h3>
                                <div className="text-sm opacity-80">{t('rematch.instructions')}</div>
                            </div>
                        </div>
                    )}

                    <div className="mt-4">
                        {!isRematchMode && (
                            <>
                                <OwnedCopiesNotice message={t('wantlist.inCollection', 'In your collection')} copies={ownedCopies.exact} />
                                {ownedCopies.exact.length === 0 && (
                                    <OwnedCopiesNotice
                                        message={t('wantlist.otherPressing', { count: ownedCopies.others.length, defaultValue: 'You own another pressing' })}
                                        copies={ownedCopies.others}
                                        isGuess
                                    />
                                )}
                            </>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                            {!isRematchMode && <WantlistButton releaseId={albumDetails.discogsId} />}
                            {albumDetails.master_id && (
                                <Link
                                    to={isRematchMode
                                        ? `/app/master/${albumDetails.master_id}?rematchItemId=${rematchItemId}${requestedFormat ? `&format=${encodeURIComponent(requestedFormat)}` : ''}`
                                        : `/app/master/${albumDetails.master_id}`}
                                    className="btn btn-outline btn-sm gap-2"
                                >
                                    <Layers size={16} aria-hidden="true" />
                                    {t('release.viewAllVersions', 'View all versions')}
                                </Link>
                            )}
                        </div>
                    </div>

                    {/* Format selection - direct click to add or rematch */}
                    {formats.length > 0 && (
                        <div className="mt-6">
                            <h3 className="text-sm font-semibold text-base-content/70 mb-3">{t('versions.selectFormat')}</h3>
                            <div className="flex flex-col gap-2">
                                {formats.map((format, index) => {
                                    const isOwned = !isRematchMode && ownsFormat(ownedCopies.exact, format);
                                    return (
                                        <button
                                            key={index}
                                            className="btn border border-base-300 bg-transparent hover:border-primary/50 hover:bg-transparent h-auto py-3 normal-case justify-start max-w-full relative overflow-hidden group"
                                            onClick={() => handleFormatClick(format)}
                                            disabled={isSubmitting || isOwned}
                                            style={getFormatButtonStyle(format.text, format.descriptions)}
                                        >
                                            <div className="absolute inset-0 bg-base-content opacity-0 group-hover:opacity-[0.08] transition-opacity pointer-events-none"></div>
                                            <div className="text-left w-full wrap-break-word whitespace-normal overflow-hidden relative z-10 flex flex-col justify-center gap-0.5">
                                                <div className="font-bold text-lg leading-tight">
                                                    {format.name}
                                                    {format.text && <span className="ml-2 wrap-break-word">{format.text}</span>}
                                                    {isOwned && <span className="ml-3 align-middle"><OwnedBadge ownership={{ kind: 'owned', count: 1 }} /></span>}
                                                </div>
                                                <div className="text-xs font-normal opacity-80 mt-1 wrap-break-word min-h-4">
                                                    {format.descriptions?.length > 0 ? format.descriptions.join(', ') : '\u00A0'}
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <div className="mt-8">
                        <Tracklist tracks={albumDetails.tracklist || []} />
                    </div>
                </div>
            </div>

            {/* Confirmation Modal */}
            <ConfirmAddModal
                isOpen={showConfirmModal}
                coverImage={albumDetails.cover_image}
                albumTitle={albumDetails.title}
                format={confirmFormat}
                price={price}
                isPriceLoading={isPriceLoading}
                conditionGradingEnabled={conditionGradingEnabled}
                onConfirm={handleConfirmAdd}
                onCancel={handleConfirmCancel}
            />
            {removeWantModal}

        </div>
    );
};

export default ReleasePage;
