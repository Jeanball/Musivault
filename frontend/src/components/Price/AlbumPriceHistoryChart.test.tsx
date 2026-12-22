import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import AlbumPriceHistoryChart from './AlbumPriceHistoryChart';
import { filterPointsByPeriod } from '../../utils/valueHistoryChart';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string) => key,
        i18n: { language: 'en' },
    }),
}));

vi.mock('../../hooks/useCurrency', () => ({
    useCurrency: () => ({
        formatValue: (value: number) => `$${value.toFixed(2)}`,
        formatCompactValue: (value: number) => `$${value}`,
        getValue: (value: number) => value,
        isLoading: false,
        rates: null,
        preferredCurrency: 'USD',
    }),
}));

vi.mock('recharts', () => ({
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="chart-container">{children}</div>,
    AreaChart: ({ children }: { children: React.ReactNode }) => <div data-testid="area-chart">{children}</div>,
    Area: () => null,
    XAxis: () => null,
    YAxis: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
}));

describe('filterPointsByPeriod', () => {
    const points = [
        { date: '2025-01-01', value: 10 },
        { date: '2026-04-01', value: 20 },
        { date: '2026-05-15', value: 25 },
        { date: '2026-06-10', value: 30 },
    ];
    const now = new Date(2026, 5, 20); // 2026-06-20

    it('includes the latest point on or before the 30-day cutoff as baseline', () => {
        expect(filterPointsByPeriod(points, '30d', now)).toEqual([
            { date: '2026-05-15', value: 25 },
            { date: '2026-06-10', value: 30 },
        ]);
    });

    it('returns all points for all period', () => {
        expect(filterPointsByPeriod(points, 'all', now)).toEqual(points);
    });
});

describe('AlbumPriceHistoryChart', () => {
    it('shows pending message when only 1 baseline point exists', () => {
        render(
            <AlbumPriceHistoryChart
                isLoading={false}
                history={{
                    eligible: true,
                    condition: 'VG+',
                    currency: 'USD',
                    points: [{ date: '2026-06-01', value: 20 }],
                }}
            />
        );

        expect(screen.getByText('album.priceHistoryTitle')).toBeInTheDocument();
        expect(screen.getByText('album.priceHistoryPending')).toBeInTheDocument();
        expect(screen.queryByTestId('area-chart')).not.toBeInTheDocument();
    });

    it('renders the chart and delta badge when 2 or more points exist', () => {
        render(
            <AlbumPriceHistoryChart
                isLoading={false}
                history={{
                    eligible: true,
                    condition: 'NM',
                    currency: 'USD',
                    points: [
                        { date: '2026-01-01', value: 40 },
                        { date: '2026-06-01', value: 50 },
                    ],
                }}
            />
        );

        expect(screen.getByTestId('area-chart')).toBeInTheDocument();
        expect(screen.getByText('NM')).toBeInTheDocument();
        expect(screen.getByText('+25.0%')).toBeInTheDocument();
        expect(screen.getByText('(+$10.00)')).toBeInTheDocument();
    });

    it('renders nothing for ineligible items', () => {
        const { container } = render(
            <AlbumPriceHistoryChart
                isLoading={false}
                history={{
                    eligible: false,
                    condition: 'VG+',
                    currency: 'USD',
                    points: [],
                }}
            />
        );

        expect(container).toBeEmptyDOMElement();
    });
});
