import React, { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { ValueChangePeriod, ValueMoversResponse } from '../../api/collection';
import { getImageUrl } from '../../utils/imageUrl';
import { revealIfCached } from '../../utils/imageReveal';
import { stripDiscogsSuffix } from '../../utils/formatters';
import { useCurrency } from '../../hooks/useCurrency';

interface ValueMoversProps {
    data: ValueMoversResponse | null;
    period: ValueChangePeriod;
    isLoading: boolean;
    onPeriodChange: (period: ValueChangePeriod) => void;
}

type MetricMode = 'percent' | 'amount';
type SortDirection = 'desc' | 'asc';

const PERIODS: readonly ValueChangePeriod[] = ['30d', '90d', '1y', 'all'];
const DEFAULT_VISIBLE_COUNT = 10;

function formatSignedPercent(value: number): string {
    if (value > 0) return `+${value.toFixed(1)}%`;
    if (value < 0) return `${value.toFixed(1)}%`;
    return '0.0%';
}

/**
 * Unified sortable ranking of Discogs albums by value appreciation or
 * depreciation over a configurable time window.
 */
const ValueMovers: React.FC<ValueMoversProps> = ({
    data,
    period,
    isLoading,
    onPeriodChange,
}) => {
    const { t } = useTranslation();
    const { formatValue, preferredCurrency } = useCurrency();
    const [metric, setMetric] = useState<MetricMode>('percent');
    const [direction, setDirection] = useState<SortDirection>('desc');
    const [expanded, setExpanded] = useState(false);

    const sortedItems = useMemo(() => {
        if (!data?.items.length) return [];
        const copy = [...data.items];
        copy.sort((a, b) => {
            const primary = metric === 'percent'
                ? a.changePercent - b.changePercent
                : a.changeAmount - b.changeAmount;
            const secondary = metric === 'percent'
                ? a.changeAmount - b.changeAmount
                : a.changePercent - b.changePercent;
            const diff = primary !== 0 ? primary : secondary;
            return direction === 'desc' ? -diff : diff;
        });
        return copy;
    }, [data, metric, direction]);

    // Nothing to show if the collection has no tracked Discogs priced items yet.
    if (!isLoading && data && data.trackedCount === 0) {
        return null;
    }

    const visibleItems = expanded ? sortedItems : sortedItems.slice(0, DEFAULT_VISIBLE_COUNT);
    const hasMore = sortedItems.length > DEFAULT_VISIBLE_COUNT;

    const formatSignedAmount = (amountUsd: number): string => {
        if (amountUsd > 0) return `+${formatValue(amountUsd)}`;
        if (amountUsd < 0) return `-${formatValue(Math.abs(amountUsd))}`;
        return formatValue(0);
    };

    const periodLabel = (p: ValueChangePeriod) => {
        switch (p) {
            case '30d': return t('stats.period30d');
            case '90d': return t('stats.period90d');
            case '1y': return t('stats.period1y');
            case 'all': return t('stats.periodSinceAdded');
        }
    };

    return (
        <div className="bg-base-100 rounded-box shadow-panel p-4 md:p-6 flex flex-col gap-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                    <h2 className="text-lg font-bold">{t('stats.valueMoversTitle')}</h2>
                    {data && data.trackedCount > 0 && (
                        <p className="text-xs text-base-content/60 mt-0.5">
                            {t('stats.valueMoversCoverage', {
                                compared: data.comparedCount,
                                tracked: data.trackedCount,
                            })}
                        </p>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* Period selector */}
                    <div className="join" role="group" aria-label={t('stats.valueMoversPeriod')}>
                        {PERIODS.map((p) => (
                            <button
                                key={p}
                                type="button"
                                onClick={() => onPeriodChange(p)}
                                className={`btn btn-xs join-item ${period === p ? 'btn-primary' : 'btn-ghost bg-base-200'}`}
                            >
                                {periodLabel(p)}
                            </button>
                        ))}
                    </div>

                    {/* Metric toggle (% vs currency amount) */}
                    <div className="join" role="group" aria-label={t('stats.valueMoversMetric')}>
                        <button
                            type="button"
                            onClick={() => setMetric('percent')}
                            className={`btn btn-xs join-item ${metric === 'percent' ? 'btn-primary' : 'btn-ghost bg-base-200'}`}
                        >
                            %
                        </button>
                        <button
                            type="button"
                            onClick={() => setMetric('amount')}
                            className={`btn btn-xs join-item ${metric === 'amount' ? 'btn-primary' : 'btn-ghost bg-base-200'}`}
                        >
                            {preferredCurrency}
                        </button>
                    </div>

                    {/* Sort direction toggle */}
                    <button
                        type="button"
                        onClick={() => setDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                        className="btn btn-xs btn-ghost bg-base-200 gap-1"
                        title={direction === 'desc' ? t('stats.sortGainsFirst') : t('stats.sortLossesFirst')}
                    >
                        {direction === 'desc'
                            ? <ArrowDownWideNarrow size={14} />
                            : <ArrowUpNarrowWide size={14} />}
                        <span>
                            {direction === 'desc' ? t('stats.sortGainsFirst') : t('stats.sortLossesFirst')}
                        </span>
                    </button>
                </div>
            </div>

            {isLoading && !data ? (
                <div className="flex justify-center py-8">
                    <span className="loading loading-spinner loading-md text-primary"></span>
                </div>
            ) : sortedItems.length === 0 ? (
                <div className="rounded-field bg-base-200/60 px-4 py-5 text-sm text-base-content/70">
                    <p>{t('stats.valueMoversEmpty')}</p>
                    {period !== 'all' && (
                        <button
                            type="button"
                            onClick={() => onPeriodChange('all')}
                            className="btn btn-link btn-xs px-0 mt-1 normal-case"
                        >
                            {t('stats.valueMoversTryAll')}
                        </button>
                    )}
                </div>
            ) : (
                <>
                    <ol className={`flex flex-col gap-2 transition-opacity ${isLoading ? 'opacity-60' : ''}`}>
                        {visibleItems.map((mover, index) => {
                            const isGain = mover.changeAmount > 0;
                            const isLoss = mover.changeAmount < 0;
                            const toneClass = isGain
                                ? 'text-success'
                                : isLoss
                                    ? 'text-error'
                                    : 'text-base-content/50';
                            const primaryDelta = metric === 'percent'
                                ? formatSignedPercent(mover.changePercent)
                                : formatSignedAmount(mover.changeAmount);
                            const secondaryDelta = metric === 'percent'
                                ? formatSignedAmount(mover.changeAmount)
                                : formatSignedPercent(mover.changePercent);

                            return (
                                <li key={mover.itemId}>
                                    <Link
                                        to={`/app/album/${mover.itemId}`}
                                        state={{ backTo: '/app/stats' }}
                                        className="flex items-center gap-3 rounded-field p-1.5 -mx-1.5 hover:bg-base-200/70 transition-colors"
                                    >
                                        <span className="w-5 shrink-0 text-right text-sm tabular-nums text-base-content/40">
                                            {index + 1}
                                        </span>
                                        <div className="size-11 shrink-0 rounded-field overflow-hidden bg-base-300">
                                            <img
                                                ref={revealIfCached}
                                                src={getImageUrl(mover.coverImage || '/placeholder-album.svg')}
                                                alt=""
                                                loading="lazy"
                                                decoding="async"
                                                className="size-full object-cover opacity-0 transition-opacity duration-300"
                                                onLoad={(e) => { e.currentTarget.classList.remove('opacity-0'); }}
                                                onError={(e) => {
                                                    e.currentTarget.onerror = null;
                                                    e.currentTarget.src = '/placeholder-album.svg';
                                                }}
                                            />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-sm font-medium" title={mover.title}>
                                                {mover.title}
                                            </div>
                                            <div className="truncate text-xs text-base-content/60">
                                                {stripDiscogsSuffix(mover.artist)}
                                                {mover.mediaCondition && ` · ${mover.mediaCondition}`}
                                            </div>
                                            <div className="text-xs text-base-content/50 tabular-nums sm:hidden">
                                                {formatValue(mover.startValue)} → {formatValue(mover.currentValue)}
                                            </div>
                                        </div>
                                        <div className="hidden sm:flex flex-col items-end shrink-0 text-xs tabular-nums text-base-content/60">
                                            <span className="font-medium text-base-content/80">
                                                {formatValue(mover.currentValue)}
                                            </span>
                                            <span>
                                                {formatValue(mover.startValue)} → {formatValue(mover.currentValue)}
                                            </span>
                                        </div>
                                        <div className={`shrink-0 flex flex-col items-end min-w-[5.25rem] tabular-nums ${toneClass}`}>
                                            <span className="inline-flex items-center gap-1 text-sm font-semibold">
                                                {isGain ? <TrendingUp size={14} /> : isLoss ? <TrendingDown size={14} /> : <Minus size={14} />}
                                                {primaryDelta}
                                            </span>
                                            <span className="text-xs opacity-75">
                                                {secondaryDelta}
                                            </span>
                                        </div>
                                    </Link>
                                </li>
                            );
                        })}
                    </ol>

                    {hasMore && (
                        <div className="flex justify-center pt-1">
                            <button
                                type="button"
                                onClick={() => setExpanded((prev) => !prev)}
                                className="btn btn-ghost btn-sm"
                            >
                                {expanded
                                    ? t('stats.showLess')
                                    : t('stats.showAll', { count: sortedItems.length })}
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default ValueMovers;
