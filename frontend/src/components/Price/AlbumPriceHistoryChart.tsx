import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { ItemPriceHistoryResponse, ValueChangePeriod } from '../../api/collection';
import { useCurrency } from '../../hooks/useCurrency';
import { filterPointsByPeriod, formatAxisDate, toChartPoints } from '../../utils/valueHistoryChart';

interface AlbumPriceHistoryChartProps {
    history: ItemPriceHistoryResponse | null;
    isLoading: boolean;
}

const PERIODS: readonly ValueChangePeriod[] = ['30d', '90d', '1y', 'all'];

const AlbumPriceHistoryChart: React.FC<AlbumPriceHistoryChartProps> = ({ history, isLoading }) => {
    const { t, i18n } = useTranslation();
    const { formatValue, formatCompactValue } = useCurrency();
    const [period, setPeriod] = useState<ValueChangePeriod>('all');

    const visiblePoints = useMemo(
        () => (history?.points ? filterPointsByPeriod(history.points, period) : []),
        [history, period]
    );

    const chartData = useMemo(() => toChartPoints(visiblePoints), [visiblePoints]);

    const delta = useMemo(() => {
        if (visiblePoints.length < 2) return null;
        const first = visiblePoints[0].value;
        const last = visiblePoints[visiblePoints.length - 1].value;
        if (first <= 0) return null;
        const amount = Math.round((last - first) * 100) / 100;
        const percent = Math.round(((last - first) / first) * 1000) / 10;
        return { amount, percent };
    }, [visiblePoints]);

    if (isLoading || !history || !history.eligible || history.points.length === 0) {
        return null;
    }

    const periodLabel = (p: ValueChangePeriod) => {
        switch (p) {
            case '30d': return t('stats.period30d');
            case '90d': return t('stats.period90d');
            case '1y': return t('stats.period1y');
            case 'all': return t('stats.periodAll');
        }
    };

    const formatSignedAmount = (amount: number) => {
        if (amount > 0) return `+${formatValue(amount, history.currency)}`;
        if (amount < 0) return `-${formatValue(Math.abs(amount), history.currency)}`;
        return formatValue(0, history.currency);
    };

    const formatSignedPercent = (pct: number) => {
        if (pct > 0) return `+${pct.toFixed(1)}%`;
        if (pct < 0) return `${pct.toFixed(1)}%`;
        return '0.0%';
    };

    return (
        <section className="mt-6 sm:border sm:border-base-300 p-4 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-bold">{t('album.priceHistoryTitle')}</h3>
                        <span className="badge badge-sm badge-ghost">{history.condition}</span>
                        {delta && (
                            <span
                                className={`inline-flex items-center gap-1 text-sm font-semibold tabular-nums ${
                                    delta.amount > 0
                                        ? 'text-success'
                                        : delta.amount < 0
                                            ? 'text-error'
                                            : 'text-base-content/50'
                                }`}
                            >
                                {delta.amount > 0
                                    ? <TrendingUp size={14} />
                                    : delta.amount < 0
                                        ? <TrendingDown size={14} />
                                        : <Minus size={14} />}
                                {formatSignedPercent(delta.percent)}
                                <span className="text-xs font-normal opacity-80">
                                    ({formatSignedAmount(delta.amount)})
                                </span>
                            </span>
                        )}
                    </div>
                </div>

                {history.points.length > 1 && (
                    <div className="join" role="group" aria-label={t('stats.valueMoversPeriod')}>
                        {PERIODS.map((p) => (
                            <button
                                key={p}
                                type="button"
                                onClick={() => setPeriod(p)}
                                className={`btn btn-xs join-item ${period === p ? 'btn-primary' : 'btn-ghost bg-base-200'}`}
                            >
                                {periodLabel(p)}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {visiblePoints.length < 2 ? (
                <p className="text-sm text-base-content/60">
                    {t('album.priceHistoryPending')}
                </p>
            ) : (
                <div className="w-full h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                            data={chartData}
                            margin={{ top: 8, right: 10, left: 0, bottom: 0 }}
                        >
                            <defs>
                                <linearGradient id="albumPriceHistoryFill" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.65} />
                                    <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0} />
                                </linearGradient>
                            </defs>
                            <CartesianGrid
                                strokeDasharray="3 3"
                                stroke="color-mix(in oklab, var(--color-base-content) 10%, transparent)"
                                vertical={false}
                            />
                            <XAxis
                                dataKey="t"
                                type="number"
                                scale="time"
                                domain={['dataMin', 'dataMax']}
                                stroke="color-mix(in oklab, var(--color-base-content) 50%, transparent)"
                                fontSize={12}
                                tickMargin={8}
                                minTickGap={24}
                                tickFormatter={(ts) => formatAxisDate(Number(ts))}
                            />
                            <YAxis
                                stroke="color-mix(in oklab, var(--color-base-content) 50%, transparent)"
                                fontSize={12}
                                tickLine={false}
                                width="auto"
                                domain={['auto', 'auto']}
                                tickFormatter={(val) => formatCompactValue(Number(val), history.currency)}
                            />
                            <Tooltip
                                contentStyle={{
                                    backgroundColor: 'var(--color-base-200)',
                                    borderColor: 'var(--color-base-300)',
                                    borderRadius: '0.5rem',
                                    color: 'var(--color-base-content)',
                                }}
                                itemStyle={{ color: 'var(--color-primary)' }}
                                formatter={(value) => [
                                    formatValue(Number(value), history.currency),
                                    t('stats.value'),
                                ]}
                                labelFormatter={(ts) =>
                                    `${t('stats.chartDateLabel')}: ${new Date(Number(ts)).toLocaleDateString(i18n.language)}`
                                }
                            />
                            <Area
                                type="monotone"
                                dataKey="value"
                                stroke="var(--color-primary)"
                                strokeWidth={2.5}
                                fillOpacity={1}
                                fill="url(#albumPriceHistoryFill)"
                            />
                        </AreaChart>
                    </ResponsiveContainer>
                </div>
            )}
        </section>
    );
};

export default AlbumPriceHistoryChart;
