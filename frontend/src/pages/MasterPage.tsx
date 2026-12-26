import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { ChevronLeft, ChevronRight, ScanBarcode } from 'lucide-react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router';
import { getRelease, getMasterVersions } from '../api/discogs';
import { rematchAlbum } from '../api/collection';
import { isApiError, isRateLimitError } from '../api/errors';
import { useWantStatuses } from '../hooks/useWantStatuses';
import { useTranslation } from 'react-i18next';
import { toastService } from '../utils/toast';
import { type AlbumDetails, type FormatDetails } from '../types/album.types';
import WantlistToggle from '../components/Wantlist/WantlistToggle';
import OwnedBadge from '../components/Common/OwnedBadge';
import OwnedCopiesNotice from '../components/Common/OwnedCopiesNotice';
import { useOwnership } from '../hooks/useOwnership';
import { useCollectionData } from '../hooks/collection/useCollectionData';
import { useNotifications } from '../context/useNotifications';
import { masterFormatTags, matchAlbum } from '../utils/ownership';
import BackButton from '../components/Common/BackButton';
import PageLoadError from '../components/Common/PageLoadError';
import { getFormatButtonStyle } from '../utils/formatColors';
import { getImageUrl } from '../utils/imageUrl';

interface MasterVersion {
    id: number;
    title: string;
    format: string;
    label: string;
    country: string;
    released: string;
    /** Catalogue number, empty when Discogs has none. */
    catno?: string;
    majorFormat: string;
}
/** One line of the versions list: a release, and the format entry it stands for. */
interface VersionRow {
    details: AlbumDetails;
    format: FormatDetails;
    versionId: number;
    catno: string;
    /** The release's other format entries, shown in the title when browsing (a 2 x LP + 7" is one release). */
    otherFormats: FormatDetails[];
}
interface VersionsPageData {
    masterTitle: string;
    masterArtist?: string;
    coverImage: string;
    formatCounts: { [key: string]: number };
    countryCounts: { [key: string]: number };
    versions: MasterVersion[];
}

type FormatFilter = 'all' | 'CD' | 'Vinyl' | 'Cassette';

const VERSIONS_PER_PAGE = 5;

/** Discogs dates come as "2005", "2005-05" or "2005-05-23". */
function getReleaseYear(released: string): string {
    return released?.slice(0, 4) || '';
}

const MasterPage: React.FC = () => {
    const { masterId } = useParams<{ masterId: string }>();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { t } = useTranslation();
    const wants = useWantStatuses();
    const owned = useOwnership();
    const { refreshCollection } = useCollectionData();
    const { refresh: refreshNotifications } = useNotifications();
    const [wantBusyId, setWantBusyId] = useState<number | null>(null);
    const [pageData, setPageData] = useState<VersionsPageData | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [loadError, setLoadError] = useState<unknown>(null);
    /** Bumped by the retry button to re-run the fetch effect. */
    const [retryCount, setRetryCount] = useState<number>(0);
    const rematchItemId = searchParams.get('rematchItemId');
    const requestedFormat = searchParams.get('format');
    const scannedBarcode = searchParams.get('barcode');
    const isRematchMode = !!rematchItemId;
    const initialFilter = requestedFormat === 'CD' || requestedFormat === 'Vinyl' || requestedFormat === 'Cassette'
        ? requestedFormat
        : 'all';

    const barcodeReleaseIds = useMemo(() => {
        const raw = searchParams.get('releases');
        if (!raw) return null;
        const ids = raw
            .split(',')
            .map(s => Number(s.trim()))
            .filter(n => Number.isInteger(n) && n > 0);
        return ids.length > 0 ? new Set(ids) : null;
    }, [searchParams]);

    const [showAllVersions, setShowAllVersions] = useState(false);
    const [filter, setFilter] = useState<FormatFilter>(initialFilter);
    const [countryFilter, setCountryFilter] = useState<string>('all');
    const [yearFilter, setYearFilter] = useState<string>('all');

    // Display pagination: every visible version costs one release lookup
    const [currentPage, setCurrentPage] = useState<number>(1);
    const listRef = useRef<HTMLDivElement>(null);

    // Release details cache: releaseId -> AlbumDetails
    const [releaseDetailsCache, setReleaseDetailsCache] = useState<Map<number, AlbumDetails>>(new Map());
    const [loadingReleaseIds, setLoadingReleaseIds] = useState<Set<number>>(new Set());

    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

    useEffect(() => {
        window.scrollTo(0, 0);
    }, []);

    useEffect(() => {
        setFilter(initialFilter);
    }, [initialFilter]);

    useEffect(() => {
        setShowAllVersions(false);
    }, [masterId, searchParams]);

    useEffect(() => {
        const fetchData = async () => {
            if (!masterId) return;
            setIsLoading(true);
            setLoadError(null);
            try {
                setPageData(await getMasterVersions<VersionsPageData>(masterId));
            } catch (error) {
                console.error('Error loading versions for this album:', error);
                setLoadError(error);
            } finally {
                setIsLoading(false);
            }
        };
        fetchData();
    }, [masterId, retryCount]);

    /** The format tags of every version ("Vinyl", "7\"", "LP"…), to tell this master's copies from another master's. */
    const masterFormats = useMemo(() => masterFormatTags(
        (pageData?.versions ?? []).map(version => [version.majorFormat, ...version.format.split(',').map(tag => tag.trim())])
    ), [pageData]);

    const barcodeMatchedVersions = useMemo(() => {
        if (!pageData || !barcodeReleaseIds || isRematchMode) return [];
        return pageData.versions.filter(version => barcodeReleaseIds.has(version.id));
    }, [pageData, barcodeReleaseIds, isRematchMode]);

    const isBarcodeFiltered = !showAllVersions && barcodeMatchedVersions.length > 0;
    const baseVersions = useMemo(
        () => (isBarcodeFiltered ? barcodeMatchedVersions : (pageData?.versions ?? [])),
        [isBarcodeFiltered, barcodeMatchedVersions, pageData]
    );

    const activeFormatCounts = useMemo(() => {
        if (!isBarcodeFiltered) return pageData?.formatCounts ?? {};
        const counts: { [key: string]: number } = { CD: 0, Vinyl: 0, Cassette: 0 };
        baseVersions.forEach(version => {
            const fmt = version.majorFormat.toLowerCase();
            if (fmt.includes('cd')) counts.CD++;
            if (fmt.includes('vinyl')) counts.Vinyl++;
            if (fmt.includes('cassette')) counts.Cassette++;
        });
        return counts;
    }, [isBarcodeFiltered, pageData, baseVersions]);

    const activeCountryCounts = useMemo(() => {
        if (!isBarcodeFiltered) return pageData?.countryCounts ?? {};
        const counts: { [key: string]: number } = {};
        baseVersions.forEach(version => {
            const country = version.country || 'Unknown';
            counts[country] = (counts[country] || 0) + 1;
        });
        return counts;
    }, [isBarcodeFiltered, pageData, baseVersions]);

    /** Years present in the visible version set, most recent first, with their version count. */
    const yearCounts = useMemo(() => {
        const counts = new Map<string, number>();
        baseVersions.forEach(version => {
            const year = getReleaseYear(version.released);
            if (year) counts.set(year, (counts.get(year) || 0) + 1);
        });
        return Array.from(counts.entries()).sort(([a], [b]) => b.localeCompare(a));
    }, [baseVersions]);

    const filteredVersions = useMemo(() => {
        return baseVersions.filter(version => {
            const matchesFormat = filter === 'all' ||
                version.majorFormat.toLowerCase().includes(filter.toLowerCase());
            const matchesCountry = countryFilter === 'all' ||
                version.country === countryFilter;
            const matchesYear = yearFilter === 'all' ||
                getReleaseYear(version.released) === yearFilter;
            return matchesFormat && matchesCountry && matchesYear;
        });
    }, [baseVersions, filter, countryFilter, yearFilter]);

    const toggleBarcodeFilter = (showAll: boolean) => {
        setShowAllVersions(showAll);
        setFilter('all');
        setCountryFilter('all');
        setYearFilter('all');
        setCurrentPage(1);
    };

    // Back to the first page when filters change
    useEffect(() => {
        setCurrentPage(1);
    }, [filter, countryFilter, yearFilter]);

    const totalPages = Math.max(1, Math.ceil(filteredVersions.length / VERSIONS_PER_PAGE));

    const visibleVersions = useMemo(() => {
        const start = (currentPage - 1) * VERSIONS_PER_PAGE;
        return filteredVersions.slice(start, start + VERSIONS_PER_PAGE);
    }, [filteredVersions, currentPage]);

    // Group visible versions by attributes for rendering
    const groupedVisibleVersions = useMemo(() => {
        const groups: { [key: string]: { header: { released: string, majorFormat: string, label: string, country: string }, versions: MasterVersion[] } } = {};
        visibleVersions.forEach(version => {
            const key = `${version.released || 'N/A'}|${version.majorFormat}|${version.label}|${version.country || ''}`;
            if (!groups[key]) {
                groups[key] = {
                    header: {
                        released: version.released,
                        majorFormat: version.majorFormat,
                        label: version.label,
                        country: version.country
                    },
                    versions: []
                };
            }
            groups[key].versions.push(version);
        });
        return Object.values(groups);
    }, [visibleVersions]);

    // Auto-fetch release details for visible versions
    const fetchReleaseDetails = useCallback(async (releaseId: number) => {
        if (releaseDetailsCache.has(releaseId) || loadingReleaseIds.has(releaseId)) return;

        setLoadingReleaseIds(prev => new Set(prev).add(releaseId));
        try {
            const release = await getRelease(releaseId);
            setReleaseDetailsCache(prev => {
                const updated = new Map(prev);
                updated.set(releaseId, release);
                return updated;
            });
        } catch (err) {
            console.log(`Error fetching release ${releaseId}:`, err);
        } finally {
            setLoadingReleaseIds(prev => {
                const updated = new Set(prev);
                updated.delete(releaseId);
                return updated;
            });
        }
    }, [releaseDetailsCache, loadingReleaseIds]);

    // Fetch details for all currently visible versions
    useEffect(() => {
        visibleVersions.forEach(version => {
            if (!releaseDetailsCache.has(version.id) && !loadingReleaseIds.has(version.id)) {
                fetchReleaseDetails(version.id);
            }
        });
    }, [visibleVersions]); // eslint-disable-line react-hooks/exhaustive-deps

    const handlePageChange = (page: number) => {
        setCurrentPage(Math.min(Math.max(page, 1), totalPages));
        listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    /** Add a release to the wantlist, or take a want kept only in Musivault off it. */
    const toggleWant = async (releaseId: number, isWanted: boolean) => {
        setWantBusyId(releaseId);
        try {
            if (isWanted) {
                await wants.remove(releaseId);
                toastService.success(t('wantlist.removed', 'Removed from your wantlist.'));
            } else {
                await wants.add(releaseId);
                toastService.success(t('wantlist.added', 'Added to your wantlist.'));
            }
        } catch {
            toastService.error(isWanted
                ? t('wantlist.removeFailed', 'Could not remove it from your wantlist.')
                : t('wantlist.addFailed', 'Could not add it to your wantlist.'));
        } finally {
            setWantBusyId(null);
        }
    };

    const handleRematch = async (newDiscogsId: number, format: FormatDetails) => {
        if (!rematchItemId) return;

        setIsSubmitting(true);
        try {
            await rematchAlbum(rematchItemId, { newDiscogsId, format });
            toastService.success(t('rematch.success'));
            void refreshCollection?.({ silent: true });
            void refreshNotifications();
            navigate(`/app/album/${rematchItemId}`, {
                replace: true,
                state: { backTo: '/app/collection' }
            });
        } catch (error) {
            console.error('Rematch failed:', error);
            const message = isApiError(error) ? error.serverMessage : undefined;
            toastService.error(message || t('rematch.failed'));
        } finally {
            setIsSubmitting(false);
        }
    };

    if (isLoading) {
        return <div className="flex justify-center items-center min-h-screen"><span className="loading loading-spinner loading-lg"></span></div>;
    }

    if (loadError) {
        return (
            <PageLoadError
                isRateLimited={isRateLimitError(loadError)}
                message={t('versions.errorLoadingVersions')}
                onRetry={() => setRetryCount(c => c + 1)}
            />
        );
    }

    if (!pageData) {
        return <div className="text-center p-8">{t('versions.noData')}</div>
    }

    return (
        <div className="p-4 md:p-8" >
            <BackButton />

            <div className="flex flex-col md:flex-row gap-8">

                <div className="md:w-1/3 lg:w-1/4 shrink-0">
                    {pageData.coverImage && (
                        <img src={pageData.coverImage} alt={`Pochette de ${pageData.masterTitle}`} className="w-full h-auto object-cover rounded-box shadow-card" />
                    )}
                    <h1 className="text-2xl font-bold mt-4">{pageData.masterTitle}</h1>
                    {pageData.masterArtist && <p className="text-lg text-base-content/80">{pageData.masterArtist}</p>}
                    <p className="text-base-content/70">
                        {isRematchMode ? t('rematch.instructions') : t('versions.chooseVersion')}
                    </p>
                </div>

                <div className="flex-1 min-w-0">
                    {/* The album's copies are found by artist and title, so this covers every page of the list.
                        Rematching a collection item has its own copy among them: no notice there. */}
                    {owned.isReady && !isRematchMode && (() => {
                        // Only copies that fit this master's formats: another master of the same title may be the 7".
                        const copies = matchAlbum(owned.index, pageData.masterArtist ?? '', pageData.masterTitle, masterFormats, Number(masterId));
                        return (
                            <OwnedCopiesNotice
                                message={t('ownership.albumInCollection', { count: copies.length, defaultValue: 'This album is in your collection' })}
                                copies={copies}
                                isGuess
                            />
                        );
                    })()}

                    {/* Barcode filter banner, or default helper tip */}
                    {barcodeMatchedVersions.length > 0 && !isRematchMode ? (
                        <div className="alert bg-base-200/70 border border-primary/30 shadow-panel py-3 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3" data-testid="barcode-filter-banner">
                            <div className="flex items-start gap-3">
                                <ScanBarcode className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                                <div className="text-sm">
                                    {isBarcodeFiltered ? (
                                        <>
                                            <p className="font-semibold">
                                                {t('versions.barcodeMatchSummary', {
                                                    count: barcodeMatchedVersions.length,
                                                    total: pageData.versions.length,
                                                    barcode: scannedBarcode || ''
                                                })}
                                            </p>
                                            <p className="text-base-content/70">
                                                {t('versions.barcodeMatchHint')}
                                            </p>
                                        </>
                                    ) : (
                                        <p className="font-semibold">
                                            {t('versions.showingAllVersions', { total: pageData.versions.length })}
                                        </p>
                                    )}
                                </div>
                            </div>
                            {pageData.versions.length > barcodeMatchedVersions.length && (
                                <button
                                    type="button"
                                    className="btn btn-outline btn-xs sm:btn-sm shrink-0 self-start sm:self-center"
                                    onClick={() => toggleBarcodeFilter(isBarcodeFiltered)}
                                >
                                    {isBarcodeFiltered
                                        ? t('versions.showAllVersions', { total: pageData.versions.length })
                                        : t('versions.showBarcodeMatchesOnly', { count: barcodeMatchedVersions.length })}
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="alert bg-base-200/50 border border-base-300 shadow-panel py-3 mb-6">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" className="stroke-info shrink-0 w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                            <div>
                                <h3 className="font-bold">
                                    {isRematchMode
                                        ? t('rematch.title')
                                        : t('versions.filterTipTitle')}
                                </h3>
                                <div className="text-sm opacity-80">
                                    {isRematchMode
                                        ? t('rematch.instructions')
                                        : t('versions.filterTipDesc')}
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center mb-6">
                        <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-medium mr-1">{t('versions.filterBy')}</p>
                            <button onClick={() => setFilter('all')} className={`btn btn-xs ${filter === 'all' ? 'btn-active btn-neutral' : ''}`}>{t('versions.all')}</button>
                            {activeFormatCounts.CD > 0 && (
                                <button onClick={() => setFilter('CD')} className={`btn btn-xs ${filter === 'CD' ? 'btn-active btn-neutral' : ''}`}>
                                    CD <div className="badge badge-primary ml-2">{activeFormatCounts.CD}</div>
                                </button>
                            )}
                            {activeFormatCounts.Vinyl > 0 && (
                                <button onClick={() => setFilter('Vinyl')} className={`btn btn-xs ${filter === 'Vinyl' ? 'btn-active btn-neutral' : ''}`}>
                                    Vinyl <div className="badge badge-primary ml-2">{activeFormatCounts.Vinyl}</div>
                                </button>
                            )}
                            {activeFormatCounts.Cassette > 0 && (
                                <button onClick={() => setFilter('Cassette')} className={`btn btn-xs ${filter === 'Cassette' ? 'btn-active btn-neutral' : ''}`}>
                                    Cassette <div className="badge badge-primary ml-2">{activeFormatCounts.Cassette}</div>
                                </button>
                            )}

                            {/* Country filter dropdown */}
                            {Object.keys(activeCountryCounts).length > 1 && (
                                <select
                                    className="select select-sm w-full sm:w-auto mt-2 sm:mt-0 sm:ml-2"
                                    value={countryFilter}
                                    onChange={(e) => setCountryFilter(e.target.value)}
                                >
                                    <option value="all">{t('versions.allCountries')}</option>
                                    {Object.entries(activeCountryCounts)
                                        .sort(([, a], [, b]) => b - a)
                                        .map(([country, count]) => (
                                            <option key={country} value={country}>
                                                {country} ({count})
                                            </option>
                                        ))
                                    }
                                </select>
                            )}

                            {/* Year filter dropdown */}
                            {yearCounts.length > 1 && (
                                <select
                                    className="select select-sm w-full sm:w-auto mt-2 sm:mt-0"
                                    value={yearFilter}
                                    onChange={(e) => setYearFilter(e.target.value)}
                                >
                                    <option value="all">{t('versions.allYears')}</option>
                                    {yearCounts.map(([year, count]) => (
                                        <option key={year} value={year}>
                                            {year} ({count})
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                    </div>

                    <div ref={listRef} className="scroll-mt-4" />

                    {filteredVersions.length === 0 ? (
                        pageData.versions.length === 0 ? (
                            <div className="text-center py-12">
                                <div className="text-4xl mb-4">📁</div>
                                <h3 className="text-lg font-semibold mb-2">{t('versions.noPhysicalVersions')}</h3>
                                <p className="text-base-content/70">{t('versions.digitalOnly')}</p>
                                <button onClick={() => navigate(-1)} className="btn btn-primary btn-sm mt-4">{t('versions.goBack')}</button>
                            </div>
                        ) : (
                            <div className="text-center py-12">
                                <div className="text-4xl mb-4">🔍</div>
                                <h3 className="text-lg font-semibold mb-2">{t('versions.noVersionsMatch')}</h3>
                                <p className="text-base-content/70">{t('versions.adjustFilters')}</p>
                                <button
                                    onClick={() => { setFilter('all'); setCountryFilter('all'); setYearFilter('all'); }}
                                    className="btn btn-outline btn-sm mt-4"
                                >
                                    {t('versions.resetFilters')}
                                </button>
                            </div>
                        )
                    ) : (
                        <div className="space-y-4">
                            {groupedVisibleVersions.map((group, groupIdx) => (
                                <div key={groupIdx} className="bg-base-200/30 rounded-box p-4 border border-base-200 hover:border-base-300 transition-colors">
                                    {/* Group Header Info */}
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-3">
                                        <span className="font-bold text-lg whitespace-nowrap">{group.header.released || 'N/A'}</span>
                                        <span className="text-base-content/40 hidden sm:inline">•</span>
                                        <span className="font-medium text-base-content/90 truncate max-w-[200px] sm:max-w-[250px]" title={group.header.majorFormat}>{group.header.majorFormat}</span>
                                        <span className="text-base-content/40 hidden sm:inline">•</span>
                                        <span className="text-base-content/70 truncate max-w-[200px] sm:max-w-[250px]" title={group.header.label}>{group.header.label}</span>
                                        <span className="text-base-content/40 hidden sm:inline">•</span>
                                        <span className="text-sm bg-base-200 px-2 py-0.5 rounded-field font-medium whitespace-nowrap">{group.header.country || t('versions.unknown')}</span>
                                    </div>

                                    {/* Formats list for this group */}
                                    <div className="flex flex-col gap-2 pl-2 border-l-2 border-base-300/50">
                                        {(() => {
                                            let isGroupLoading = false;
                                            const rows: VersionRow[] = [];

                                            // One row per version, so pressings that look alike (same year, label and format
                                            // text) each keep their own release page; the catalogue number tells them apart.
                                            // Rematching picks a format of the release, so there it is one row per format.
                                            group.versions.forEach(version => {
                                                if (loadingReleaseIds.has(version.id)) {
                                                    isGroupLoading = true;
                                                }
                                                const details = releaseDetailsCache.get(version.id);
                                                const formats = details?.availableFormats ?? [];
                                                if (!details || formats.length === 0) return;
                                                const rawCatno = (version.catno ?? '').trim();
                                                // Discogs fills missing catalogue numbers with "none"; hide that placeholder.
                                                const catno = rawCatno.toLowerCase() === 'none' ? '' : rawCatno;
                                                if (isRematchMode) {
                                                    formats.forEach(format => rows.push({ details, format, versionId: version.id, catno, otherFormats: [] }));
                                                } else {
                                                    rows.push({ details, format: formats[0], versionId: version.id, catno, otherFormats: formats.slice(1) });
                                                }
                                            });

                                            if (isGroupLoading) {
                                                return (
                                                    <div className="text-sm text-base-content/40 flex items-center py-1">
                                                        <span className="loading loading-spinner loading-xs mr-2"></span>
                                                        {t('versions.loadingFormats')}
                                                    </div>
                                                );
                                            }

                                            if (rows.length === 0) {
                                                return null;
                                            }

                                            return rows.map((row, index) => {
                                                const { details, format, versionId, catno, otherFormats } = row;

                                                const descStr = format.descriptions?.join(', ') || '';
                                                const titleOf = (f: FormatDetails) => f.text || f.descriptions?.join(', ') || f.name;
                                                const displayTitle = [format, ...otherFormats].map(titleOf).join(' + ');
                                                const displaySubtitle = format.text ? descStr : '';

                                                // Rematching replaces a collection item's release, so the wantlist has no part in it.
                                                const showWant = wants.isReady && !isRematchMode;
                                                const want = wants.statusOf(details.discogsId);
                                                // This very release is in the collection: matched by its Discogs id, so it is exact.
                                                const copies = owned.isReady && !isRematchMode
                                                    ? owned.index.byRelease.get(details.discogsId)?.length ?? 0
                                                    : 0;
                                                const rowClass = 'btn btn-sm border border-base-300 bg-transparent hover:border-primary/50 hover:bg-transparent normal-case justify-start text-left group transition-all flex-1 min-w-0 h-auto py-2 px-3 relative overflow-hidden';
                                                const rowContent = (
                                                    <>
                                                        {/* Subtle Hover Overlay for all buttons including those with gradients */}
                                                        <div className="absolute inset-0 bg-base-content opacity-0 group-hover:opacity-[0.08] transition-opacity pointer-events-none"></div>

                                                        <div className="flex items-center gap-3 w-full relative z-10">
                                                            <img
                                                                src={getImageUrl(details?.thumb || details?.cover_image || pageData.coverImage)}
                                                                alt=""
                                                                className="w-10 h-10 object-cover rounded-field shadow-panel bg-base-300 shrink-0"
                                                                loading="lazy"
                                                            />
                                                            <div className="flex flex-col items-start min-w-0 flex-1 w-full gap-0.5">
                                                                <div className="flex items-center w-full gap-1.5 min-w-0">
                                                                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0 flex-1">
                                                                        <span className="font-bold whitespace-normal wrap-break-word overflow-hidden text-sm min-w-0">{displayTitle}</span>
                                                                        {copies > 0 && <OwnedBadge ownership={{ kind: 'owned', count: copies }} />}
                                                                    </div>
                                                                    <ChevronRight size={16} className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                                                                </div>
                                                                {/* Render a non-breaking space if empty to ensure uniform button height */}
                                                                <span className="text-xs wrap-break-word whitespace-normal leading-tight mt-0.5 text-base-content/80 font-medium min-h-4">
                                                                    {displaySubtitle || '\u00A0'}
                                                                </span>
                                                                {catno && (
                                                                    <span className="text-xs text-base-content/60 font-mono whitespace-normal wrap-break-word max-w-full" title={t('album.catalogNumber', 'Catalog Number')}>
                                                                        {catno}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </>
                                                );

                                                // A version opens its release page, where its details are checked before it is added to the
                                                // collection or the wantlist. Rematching picks the new release right here instead.
                                                return (
                                                    <div key={`${versionId}-${index}`} className="flex items-stretch gap-2 min-w-0">
                                                        {isRematchMode ? (
                                                            <button
                                                                className={rowClass}
                                                                onClick={() => void handleRematch(details.discogsId, format)}
                                                                disabled={isSubmitting}
                                                                title={t('album.rematch')}
                                                                style={getFormatButtonStyle(format.text, format.descriptions)}
                                                            >
                                                                {rowContent}
                                                            </button>
                                                        ) : (
                                                            <Link
                                                                to={`/app/release/${details.discogsId}`}
                                                                className={rowClass}
                                                                title={t('versions.viewRelease', 'View release details')}
                                                                style={getFormatButtonStyle(format.text, format.descriptions)}
                                                            >
                                                                {rowContent}
                                                            </Link>
                                                        )}
                                                        {showWant && (
                                                            <WantlistToggle
                                                                status={want}
                                                                isBusy={wantBusyId === details.discogsId}
                                                                onAdd={() => void toggleWant(details.discogsId, false)}
                                                                onRemove={() => void toggleWant(details.discogsId, true)}
                                                            />
                                                        )}
                                                    </div>
                                                );
                                            });
                                        })()}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {totalPages > 1 && (
                        <div className="flex justify-center items-center gap-2 mt-6">
                            <button
                                className="btn btn-sm btn-ghost gap-1"
                                onClick={() => handlePageChange(currentPage - 1)}
                                disabled={currentPage === 1}
                            >
                                <ChevronLeft size={16} />
                                <span className="hidden sm:inline">{t('versions.previousPage')}</span>
                            </button>
                            <span className="text-sm font-medium px-2">
                                {t('versions.pageOf', { current: currentPage, total: totalPages })}
                            </span>
                            <button
                                className="btn btn-sm btn-ghost gap-1"
                                onClick={() => handlePageChange(currentPage + 1)}
                                disabled={currentPage === totalPages}
                            >
                                <span className="hidden sm:inline">{t('versions.nextPage')}</span>
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    )}
                </div>
            </div>

        </div>

    );
};

export default MasterPage;
