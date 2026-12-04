import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, RefreshCw, Search, Tag } from 'lucide-react';
import CollectionWantlistSwitch from '../components/Wantlist/CollectionWantlistSwitch';
import WantCard from '../components/Wantlist/WantCard';
import { getWantlist, refreshWantlist, removeFromWantlist, startPriceCheck } from '../api/wantlist';
import { isApiError, isCanceledError } from '../api/errors';
import { useArtistSortPreference } from '../hooks/useArtistSortPreference';
import { useDebounce } from '../hooks/useDebounce';
import { toastService } from '../utils/toast';
import { ALL_FORMATS, applyWantFilters, defaultOrder, latestPriceCheck, sortWants, wantFormats, type SortOrder, type WantSort } from '../utils/wantlist';
import type { PriceCheck, WantItem, WantlistConnection } from '../types/wantlist.types';

/** How often the page re-reads the wantlist while a price check runs, to show prices as they arrive. */
const PRICE_POLL_MS = 3000;

const SORTS: WantSort[] = ['added', 'artist', 'title', 'year', 'format', 'label', 'price'];
const SORT_STORAGE_KEY = 'musivault_wantlist_sort';

/** The sort kept for this browser session, like the collection's; the newest wants first otherwise. */
const initialSort = (): { sort: WantSort; order: SortOrder } => {
    try {
        const stored = JSON.parse(sessionStorage.getItem(SORT_STORAGE_KEY) ?? 'null');
        if (SORTS.includes(stored?.sort) && (stored.order === 'asc' || stored.order === 'desc')) return stored;
    } catch {
        // No storage, or unreadable: use the default.
    }
    return { sort: 'added', order: defaultOrder('added') };
};

/** The user's wantlist: search, sort, and a link from each record to its copies for sale on Discogs. */
const WantlistPage: React.FC = () => {
    const { t } = useTranslation();
    const ignoreLeadingArticle = useArtistSortPreference();
    const [wants, setWants] = useState<WantItem[]>([]);
    const [connection, setConnection] = useState<WantlistConnection>('notConnected');
    const [priceCheck, setPriceCheck] = useState<PriceCheck | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [query, setQuery] = useState('');
    const [{ sort, order }, setSortState] = useState(initialSort);
    const [format, setFormat] = useState(ALL_FORMATS);
    const [forSaleOnly, setForSaleOnly] = useState(false);
    const [musivaultOnly, setMusivaultOnly] = useState(false);
    const [hideOwned, setHideOwned] = useState(false);
    const debouncedQuery = useDebounce(query, 200);

    useEffect(() => {
        try {
            sessionStorage.setItem(SORT_STORAGE_KEY, JSON.stringify({ sort, order }));
        } catch {
            // The sort just isn't remembered.
        }
    }, [sort, order]);

    useEffect(() => {
        const controller = new AbortController();
        getWantlist(controller.signal)
            .then(data => {
                setWants(data.wants);
                setConnection(data.connection);
                setPriceCheck(data.priceCheck);
            })
            .catch(error => {
                if (!isCanceledError(error)) setLoadFailed(true);
            })
            .finally(() => setIsLoading(false));
        return () => controller.abort();
    }, []);

    const handleRefresh = useCallback(async () => {
        setIsRefreshing(true);
        try {
            const result = await refreshWantlist();
            const data = await getWantlist();
            setWants(data.wants);
            setConnection(data.connection);
            setLoadFailed(false);
            toastService.success(t('wantlist.refreshed', { added: result.added, total: result.total, defaultValue: 'Wantlist updated: {{added}} new, {{total}} on Discogs.' }));
        } catch (error) {
            const status = isApiError(error) ? error.status : 0;
            // The connection changed since the page loaded (switched off, token rejected): stop offering the button.
            if (status === 400) setConnection('notConnected');
            toastService.error(
                status === 400 ? t('wantlist.notConnected', 'Connect your Discogs account in Settings first.')
                    : status === 409 ? t('wantlist.busy', 'Discogs is busy or needs reconnecting. Check Settings and try again.')
                        : t('wantlist.refreshFailed', 'Could not read your Discogs wantlist.')
            );
        } finally {
            setIsRefreshing(false);
        }
    }, [t]);

    const isChecking = priceCheck?.status === 'queued' || priceCheck?.status === 'running';

    // While a check runs, read the wantlist again every few seconds so prices show up as they arrive, and say
    // how it ended once it has.
    useEffect(() => {
        if (!isChecking) return;
        const timer = setInterval(() => {
            getWantlist()
                .then(data => {
                    setWants(data.wants);
                    setPriceCheck(data.priceCheck);
                    if (data.priceCheck?.status === 'completed') toastService.success(t('wantlist.pricesUpdated', 'Prices updated.'));
                    if (data.priceCheck?.status === 'error') {
                        toastService.error(data.priceCheck.errorCode === 'needsReconnect'
                            ? t('wantlist.priceCheckReconnect', 'Discogs no longer accepts your token. Reconnect in Settings.')
                            : t('wantlist.priceCheckFailed', 'The price check stopped because Discogs did not answer. The prices found so far are kept.'));
                    }
                })
                // A missed poll is retried at the next one.
                .catch(() => undefined);
        }, PRICE_POLL_MS);
        return () => clearInterval(timer);
    }, [isChecking, t]);

    const handleCheckPrices = useCallback(async () => {
        try {
            setPriceCheck(await startPriceCheck());
        } catch (error) {
            const status = isApiError(error) ? error.status : 0;
            toastService.error(
                status === 409 ? t('wantlist.priceCheckReconnect', 'Discogs no longer accepts your token. Reconnect in Settings.')
                    : status === 400 ? t('wantlist.priceCheckUnavailable', 'This server has no Discogs credentials to check prices with.')
                        : t('wantlist.priceCheckFailed', 'The price check stopped because Discogs did not answer. The prices found so far are kept.')
            );
        }
    }, [t]);

    const handleRemove = useCallback(async (want: WantItem) => {
        try {
            await removeFromWantlist(want._id);
            setWants(current => current.filter(w => w._id !== want._id));
            toastService.success(t('wantlist.removed', 'Removed from your wantlist.'));
        } catch {
            toastService.error(t('wantlist.removeFailed', 'Could not remove it from your wantlist.'));
        }
    }, [t]);

    const pricesCheckedAt = useMemo(() => latestPriceCheck(wants), [wants]);

    const visible = useMemo(
        () => sortWants(applyWantFilters(wants, { query: debouncedQuery, format, forSaleOnly, musivaultOnly, hideOwned }), sort, ignoreLeadingArticle, order),
        [wants, debouncedQuery, format, forSaleOnly, musivaultOnly, hideOwned, sort, order, ignoreLeadingArticle]
    );
    const formats = useMemo(() => wantFormats(wants), [wants]);
    // The switches only appear when they could change something.
    const hasPrices = pricesCheckedAt !== undefined;
    const hasOwned = useMemo(() => wants.some(want => want.owned), [wants]);
    const hasLocalWants = useMemo(() => wants.some(want => want.origin === 'musivault'), [wants]);

    const canRefresh = connection === 'connected';
    const refreshButton = canRefresh && (
        <button className="btn btn-primary btn-sm" onClick={handleRefresh} disabled={isRefreshing}>
            <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />
            {t('wantlist.refresh', 'Update from Discogs')}
        </button>
    );

    // Without a working connection there is nothing to copy from: say what to do instead of offering the button.
    const connectionHint = connection === 'connected' ? null : (
        <div role="status" className="alert alert-info mb-4 text-sm" data-testid="wantlist-connection-hint">
            <span className="flex-1">
                {connection === 'needsReconnect'
                    ? t('wantlist.reconnectHint', 'Discogs no longer accepts your token. Reconnect your account in Settings to update the wantlist.')
                    : t('wantlist.connectHint', 'Connect your Discogs account in Settings to copy your wantlist from Discogs.')}
            </span>
            <Link to="/app/settings" className="btn btn-sm">
                {connection === 'needsReconnect' ? t('wantlist.reconnectInSettings', 'Reconnect in Settings') : t('wantlist.connectInSettings', 'Connect Discogs in Settings')}
            </Link>
        </div>
    );

    return (
        <div className="p-2 md:p-4">
            <CollectionWantlistSwitch />

            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-2xl font-bold">
                    {t('wantlist.title', 'Wantlist')}
                    {wants.length > 0 && <span className="ml-2 text-base font-normal text-base-content/60">{wants.length}</span>}
                </h1>
                {wants.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        <button className="btn btn-outline btn-sm" onClick={handleCheckPrices} disabled={isChecking}>
                            <Tag size={16} aria-hidden="true" />
                            {isChecking
                                ? t('wantlist.checkingPrices', { done: priceCheck?.done ?? 0, total: priceCheck?.total ?? 0, defaultValue: 'Checking prices… {{done}} of {{total}}' })
                                : t('wantlist.checkPrices', 'Check prices')}
                        </button>
                        {refreshButton}
                    </div>
                )}
            </div>
            {pricesCheckedAt && (
                <p className="-mt-2 mb-4 text-xs text-base-content/60" data-testid="prices-note">
                    {t('wantlist.pricesChecked', { date: new Date(pricesCheckedAt).toLocaleString(), defaultValue: 'Prices checked {{date}}.' })}{' '}
                    {t('wantlist.pricesNote', 'Lowest asking price anywhere, without shipping.')}
                </p>
            )}

            {!isLoading && !loadFailed && connectionHint}

            {isLoading && <div className="flex justify-center py-16"><span className="loading loading-spinner loading-lg" /></div>}

            {!isLoading && loadFailed && (
                <div role="alert" className="alert alert-error">{t('wantlist.loadFailed', 'Could not load your wantlist.')}</div>
            )}

            {!isLoading && !loadFailed && wants.length === 0 && (
                <div className="flex flex-col items-center gap-3 py-16 text-center">
                    <p className="max-w-md text-base-content/70">
                        {canRefresh
                            ? t('wantlist.empty', 'Your wantlist is empty here. Copy the records you want from your Discogs account.')
                            : t('wantlist.emptyNotConnected', 'Your wantlist is empty here. Once your Discogs account is connected, you can copy the records you want from it.')}
                    </p>
                    {refreshButton}
                </div>
            )}

            {!isLoading && wants.length > 0 && (
                <>
                    <div className="mb-4 flex flex-col gap-2 sm:flex-row">
                        <label className="input input-bordered flex flex-1 items-center gap-2">
                            <Search size={16} aria-hidden="true" />
                            <input
                                type="search"
                                className="grow"
                                value={query}
                                onChange={event => setQuery(event.target.value)}
                                placeholder={t('wantlist.searchPlaceholder', 'Search artist, title, label, style…')}
                                aria-label={t('wantlist.searchPlaceholder', 'Search artist, title, label, style…')}
                            />
                        </label>
                        <div className="flex gap-2">
                            <select
                                className="select select-bordered grow"
                                value={sort}
                                onChange={event => {
                                    // A new column starts in its natural direction, like the collection's.
                                    const next = event.target.value as WantSort;
                                    setSortState({ sort: next, order: defaultOrder(next) });
                                }}
                                aria-label={t('wantlist.sortBy', 'Sort by')}
                            >
                                {SORTS.map(option => (
                                    <option key={option} value={option}>{t(`wantlist.sort.${option}`, option)}</option>
                                ))}
                            </select>
                            <button
                                className="btn btn-square btn-outline"
                                onClick={() => setSortState({ sort, order: order === 'asc' ? 'desc' : 'asc' })}
                                aria-label={order === 'asc' ? t('wantlist.sortAscending', 'Ascending') : t('wantlist.sortDescending', 'Descending')}
                            >
                                {order === 'asc' ? <ArrowUp size={16} aria-hidden="true" /> : <ArrowDown size={16} aria-hidden="true" />}
                            </button>
                        </div>
                    </div>

                    {(formats.length > 1 || hasPrices || hasLocalWants || hasOwned) && (
                        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                            {formats.length > 1 && (
                                <select
                                    className="select select-bordered select-sm"
                                    value={format}
                                    onChange={event => setFormat(event.target.value)}
                                    aria-label={t('wantlist.format', 'Format')}
                                >
                                    <option value={ALL_FORMATS}>{t('wantlist.allFormats', 'All formats')}</option>
                                    {formats.map(name => <option key={name} value={name}>{name}</option>)}
                                </select>
                            )}
                            {hasPrices && (
                                <label className="label cursor-pointer gap-2 p-0 text-sm">
                                    <input type="checkbox" className="checkbox checkbox-sm" checked={forSaleOnly} onChange={event => setForSaleOnly(event.target.checked)} />
                                    {t('wantlist.forSaleOnly', 'For sale only')}
                                </label>
                            )}
                            {hasOwned && (
                                <label className="label cursor-pointer gap-2 p-0 text-sm">
                                    <input type="checkbox" className="checkbox checkbox-sm" checked={hideOwned} onChange={event => setHideOwned(event.target.checked)} />
                                    {t('wantlist.hideOwned', 'Hide records I own')}
                                </label>
                            )}
                            {hasLocalWants && (
                                <label className="label cursor-pointer gap-2 p-0 text-sm">
                                    <input type="checkbox" className="checkbox checkbox-sm" checked={musivaultOnly} onChange={event => setMusivaultOnly(event.target.checked)} />
                                    {t('wantlist.musivaultOnly', 'Musivault only')}
                                </label>
                            )}
                        </div>
                    )}

                    {visible.length === 0 ? (
                        <p className="py-12 text-center text-base-content/60">{t('wantlist.noMatches', 'No wants match your search.')}</p>
                    ) : (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                            {visible.map(want => <WantCard key={want._id} want={want} onRemove={handleRemove} />)}
                        </div>
                    )}
                </>
            )}

            <p className="mt-8 text-center text-xs text-base-content/50">{t('wantlist.attribution', 'Data provided by Discogs.')}</p>
        </div>
    );
};

export default WantlistPage;
