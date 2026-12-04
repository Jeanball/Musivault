import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import CollectionWantlistSwitch from './CollectionWantlistSwitch';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const renderAt = (path: string) => render(<MemoryRouter initialEntries={[path]}><CollectionWantlistSwitch /></MemoryRouter>);

describe('CollectionWantlistSwitch', () => {
    it('links to both pages and marks the current one', () => {
        renderAt('/app/wantlist');

        expect(screen.getByRole('tab', { name: 'nav.collection' })).toHaveAttribute('href', '/app/collection');
        expect(screen.getByRole('tab', { name: 'nav.wantlist' })).toHaveAttribute('href', '/app/wantlist');
        expect(screen.getByRole('tab', { name: 'nav.wantlist' })).toHaveClass('tab-active');
        expect(screen.getByRole('tab', { name: 'nav.collection' })).not.toHaveClass('tab-active');
    });

    it('marks Collection on the collection page', () => {
        renderAt('/app/collection');

        expect(screen.getByRole('tab', { name: 'nav.collection' })).toHaveClass('tab-active');
    });

    it('is for phones only: hidden from the lg breakpoint up', () => {
        renderAt('/app/collection');

        expect(screen.getByTestId('collection-wantlist-switch')).toHaveClass('lg:hidden');
    });
});
