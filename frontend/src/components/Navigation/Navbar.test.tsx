import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Navbar from './Navbar';
import { useDiscogsPending } from '../../context/DiscogsPendingContext';
import { useNotifications } from '../../context/useNotifications';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string, options?: unknown) => (typeof options === 'object' ? `${key}:${JSON.stringify(options)}` : key) })
}));
vi.mock('../../context/DiscogsPendingContext', () => ({ useDiscogsPending: vi.fn() }));
vi.mock('../../context/useNotifications', () => ({ useNotifications: vi.fn() }));

const pending = (count: number) => ({
    newOnDiscogs: count, merged: 0, flagged: 0, wantsNew: 0, wantsRemoved: 0, count, showNotice: false, dismissNotice: vi.fn(), refresh: vi.fn()
});
const renderNavbar = (path = '/app') => render(<MemoryRouter initialEntries={[path]}><Navbar username="alex" isAdmin={false} onLogout={vi.fn()} /></MemoryRouter>);

describe('Navbar Discogs badge', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useNotifications).mockReturnValue({ count: 0, refresh: vi.fn() });
    });

    it('shows the number of changes waiting next to Notifications, in both menus', () => {
        vi.mocked(useDiscogsPending).mockReturnValue(pending(4));

        renderNavbar();

        expect(screen.getAllByLabelText('notifications.badge:{"count":4}')).toHaveLength(2);
        // Desktop avatar, desktop Notifications link, mobile dock Account icon, mobile Notifications link.
        expect(screen.getAllByText('4')).toHaveLength(4);
    });

    it('caps compact Account indicators at 99+ when many changes are waiting', () => {
        vi.mocked(useDiscogsPending).mockReturnValue(pending(120));

        renderNavbar();

        expect(screen.getAllByText('99+')).toHaveLength(2);
        expect(screen.getAllByLabelText('notifications.badge:{"count":120}')).toHaveLength(2);
    });

    it('keeps showing it while the notice is dismissed: it follows what is left to do', () => {
        vi.mocked(useDiscogsPending).mockReturnValue({ ...pending(4), showNotice: false });

        renderNavbar();

        expect(screen.getAllByLabelText(/notifications.badge/).length).toBeGreaterThan(0);
    });

    it('shows no badge when nothing is waiting', () => {
        vi.mocked(useDiscogsPending).mockReturnValue(pending(0));

        renderNavbar();

        expect(screen.queryByLabelText(/notifications.badge/)).not.toBeInTheDocument();
    });

    it('includes unread notifications in the Notifications badge even when Discogs sync has none', () => {
        vi.mocked(useDiscogsPending).mockReturnValue(pending(0));
        vi.mocked(useNotifications).mockReturnValue({ count: 3, refresh: vi.fn() });

        renderNavbar();

        expect(screen.getAllByText('3')).toHaveLength(4);
        expect(screen.getAllByRole('link', { name: /notifications\.title/ })).toHaveLength(2);
    });
});

describe('Navbar Wantlist entry', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useDiscogsPending).mockReturnValue(pending(0));
        vi.mocked(useNotifications).mockReturnValue({ count: 0, refresh: vi.fn() });
    });

    const collectionLinks = () => screen.getAllByRole('link', { name: /nav\.collection/ });

    it('has a Wantlist item in the top menu but none in the bottom bar, which has no room for a sixth', () => {
        renderNavbar();

        expect(screen.getAllByRole('link', { name: /nav\.wantlist/ })).toHaveLength(1);
        expect(document.querySelector('.dock')?.querySelector('a[href="/app/wantlist"]')).toBeNull();
    });

    it('lights the Wantlist item on the wantlist page and not the Collection item', () => {
        renderNavbar('/app/wantlist');

        const [desktopCollection] = collectionLinks();
        expect(screen.getByRole('link', { name: /nav\.wantlist/ })).toHaveClass('menu-active');
        expect(desktopCollection).not.toHaveClass('menu-active');
    });

    it('keeps the Collection cell of the bottom bar lit on the wantlist page, where the switch lives', () => {
        renderNavbar('/app/wantlist');

        const dockCollection = collectionLinks().find(link => link.closest('.dock'));
        expect(dockCollection).toHaveClass('dock-active');
    });

    it('does not light the Wantlist item on the collection page', () => {
        renderNavbar('/app/collection');

        expect(screen.getByRole('link', { name: /nav\.wantlist/ })).not.toHaveClass('menu-active');
    });
});
