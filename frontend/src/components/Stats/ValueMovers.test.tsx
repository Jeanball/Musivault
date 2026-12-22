import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import ValueMovers from './ValueMovers';
import type { ValueMoversResponse } from '../../api/collection';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, params?: Record<string, unknown>) =>
            params ? `${key}:${JSON.stringify(params)}` : key,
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

const sampleData: ValueMoversResponse = {
    period: 'all',
    trackedCount: 5,
    comparedCount: 3,
    items: [
        {
            itemId: 'item-pct',
            albumId: 'a1',
            discogsId: 101,
            title: 'High Percent',
            artist: 'Artist A',
            coverImage: '',
            mediaCondition: 'VG+',
            startDate: '2026-01-01',
            endDate: '2026-06-01',
            startValue: 10,
            currentValue: 20,
            changeAmount: 10,
            changePercent: 100,
        },
        {
            itemId: 'item-amt',
            albumId: 'a2',
            discogsId: 102,
            title: 'High Dollar',
            artist: 'Artist B',
            coverImage: '',
            mediaCondition: 'NM',
            startDate: '2026-01-01',
            endDate: '2026-06-01',
            startValue: 100,
            currentValue: 150,
            changeAmount: 50,
            changePercent: 50,
        },
        {
            itemId: 'item-loss',
            albumId: 'a3',
            discogsId: 103,
            title: 'Dropped Value',
            artist: 'Artist C',
            coverImage: '',
            mediaCondition: 'VG',
            startDate: '2026-01-01',
            endDate: '2026-06-01',
            startValue: 40,
            currentValue: 25,
            changeAmount: -15,
            changePercent: -37.5,
        },
    ],
};

describe('ValueMovers', () => {
    it('sorts by percent descending by default, switches to amount, and flips sort direction', () => {
        const onPeriodChange = vi.fn();
        render(
            <MemoryRouter>
                <ValueMovers
                    data={sampleData}
                    period="all"
                    isLoading={false}
                    onPeriodChange={onPeriodChange}
                />
            </MemoryRouter>
        );

        const getTitles = () => screen.getAllByRole('link').map((el) => el.textContent);

        // Default: percent descending -> High Percent (+100%), High Dollar (+50%), Dropped Value (-37.5%)
        expect(getTitles()[0]).toContain('High Percent');
        expect(getTitles()[1]).toContain('High Dollar');
        expect(getTitles()[2]).toContain('Dropped Value');

        // Switch metric to currency amount -> High Dollar (+$50), High Percent (+$10), Dropped Value (-$15)
        fireEvent.click(screen.getByRole('button', { name: 'USD' }));
        expect(getTitles()[0]).toContain('High Dollar');
        expect(getTitles()[1]).toContain('High Percent');
        expect(getTitles()[2]).toContain('Dropped Value');

        // Flip direction -> Losses first: Dropped Value (-$15) first
        fireEvent.click(screen.getByRole('button', { name: 'stats.sortGainsFirst' }));
        expect(getTitles()[0]).toContain('Dropped Value');

        // Trigger period change
        fireEvent.click(screen.getByRole('button', { name: 'stats.period30d' }));
        expect(onPeriodChange).toHaveBeenCalledWith('30d');
    });

    it('renders cold-start notice when tracked albums have no comparable deltas yet', () => {
        const onPeriodChange = vi.fn();
        render(
            <MemoryRouter>
                <ValueMovers
                    data={{ period: '30d', trackedCount: 12, comparedCount: 0, items: [] }}
                    period="30d"
                    isLoading={false}
                    onPeriodChange={onPeriodChange}
                />
            </MemoryRouter>
        );

        expect(screen.getByText('stats.valueMoversEmpty')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'stats.valueMoversTryAll' }));
        expect(onPeriodChange).toHaveBeenCalledWith('all');
    });

    it('renders nothing when no Discogs items are tracked', () => {
        const { container } = render(
            <MemoryRouter>
                <ValueMovers
                    data={{ period: 'all', trackedCount: 0, comparedCount: 0, items: [] }}
                    period="all"
                    isLoading={false}
                    onPeriodChange={vi.fn()}
                />
            </MemoryRouter>
        );

        expect(container).toBeEmptyDOMElement();
    });
});
