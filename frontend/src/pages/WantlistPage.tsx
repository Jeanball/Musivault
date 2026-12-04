import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Search } from 'lucide-react';
import CollectionWantlistSwitch from '../components/Wantlist/CollectionWantlistSwitch';
import WantCard from '../components/Wantlist/WantCard';
import { getWantlist, refreshWantlist, removeFromWantlist } from '../api/wantlist';
import { isApiError, isCanceledError } from '../api/errors';
import { useArtistSortPreference } from '../hooks/useArtistSortPreference';
import { useDebounce } from '../hooks/useDebounce';
import { toastService } from '../utils/toast';
import { filterWants, sortWants, type WantSort } from '../utils/wantlist';
import type { WantItem, WantlistConnection } from '../types/wantlist.types';

const SORTS: WantSort[] = ['added', 'artist', 'title', 'year'];

/** The user's wantlist: search, sort, and a link from each record to its copies for sale on Discogs. */
const WantlistPage: React.FC = () => {
    const { t } = useTranslation();
    const ignoreLeadingArticle = useArtistSortPreference();
    const [wants, setWants] = useState<WantItem[]>([]);
    const [connection, setConnection] = useState<WantlistConnection>('notConnected');
    const [isLoading, setIsLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [query, setQuery] = useState('');
    const [sort, setSort] = useState<WantSort>('added');
    const debouncedQuery = useDebounce(query, 200);

    useEffect(() => {
        const controller = new AbortController();
        getWantlist(controller.signal)
            .then(data => {
                setWants(data.wants);
                setConnection(data.connection);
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

    const handleRemove = useCallback(async (want: WantItem) => {
        try {
            await removeFromWantlist(want._id);
            setWants(current => current.filter(w => w._id !== want._id));
            toastService.success(t('wantlist.removed', 'Removed from your wantlist.'));
        } catch {
            toastService.error(t('wantlist.removeFailed', 'Could not remove it from your wantlist.'));
        }
    }, [t]);

    const visible = useMemo(
        () => sortWants(filterWants(wants, debouncedQuery), sort, ignoreLeadingArticle),
        [wants, debouncedQuery, sort, ignoreLeadingArticle]
    );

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
                {wants.length > 0 && refreshButton}
            </div>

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
                        <select
                            className="select select-bordered"
                            value={sort}
                            onChange={event => setSort(event.target.value as WantSort)}
                            aria-label={t('wantlist.sortBy', 'Sort by')}
                        >
                            {SORTS.map(option => (
                                <option key={option} value={option}>{t(`wantlist.sort.${option}`, option)}</option>
                            ))}
                        </select>
                    </div>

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
