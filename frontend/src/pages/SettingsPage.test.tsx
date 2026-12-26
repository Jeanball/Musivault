import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import SettingsPage from './SettingsPage';
import { getDiscogsAccount } from '../api/discogsAccount';
import { useDiscogsPending } from '../context/DiscogsPendingContext';
import { useNotifications } from '../context/useNotifications';
import type { DiscogsAccountStatus } from '../types/discogsAccount.types';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));
vi.mock('../api/discogsAccount', () => ({ getDiscogsAccount: vi.fn() }));
vi.mock('../context/DiscogsPendingContext', () => ({ useDiscogsPending: vi.fn() }));
vi.mock('../context/useNotifications', () => ({ useNotifications: vi.fn() }));
// The sections have their own tests; here they only have to appear or not.
vi.mock('../components/Settings/ProfileSettings', () => ({ default: () => <div data-testid="profile" /> }));
vi.mock('../components/Settings/PreferencesSettings', () => ({ default: () => null }));
vi.mock('../components/Settings/NotificationsSettings', () => ({
    default: ({ onOpenDiscogs }: { onOpenDiscogs?: () => void }) => (
        <div data-testid="notifications-settings">
            <button type="button" onClick={onOpenDiscogs}>open-discogs</button>
        </div>
    )
}));
vi.mock('../components/Settings/AboutSettings', () => ({ default: () => null }));
vi.mock('../components/Settings/ImportSettings', () => ({ default: () => null }));
vi.mock('../components/Settings/ExportSettings', () => ({ default: () => null }));
vi.mock('../components/Settings/DiscogsSettings', () => ({ default: () => <div data-testid="discogs-settings" /> }));

const unavailable: DiscogsAccountStatus = { available: false, reason: 'noEncryptionKey' };
const available: DiscogsAccountStatus = { available: true, canUseServerAccount: false, connection: null };

/** Rendered under an outlet, as in the app, which says whether the user is an administrator. */
const renderPage = ({ isAdmin = false, url = '/app/settings' } = {}) => render(
    <MemoryRouter initialEntries={[url]}>
        <Routes>
            <Route element={<Outlet context={{ isAdmin }} />}>
                <Route path="/app/settings" element={<SettingsPage />} />
            </Route>
        </Routes>
    </MemoryRouter>
);

/** The desktop menu; the phone grid holds the same entries. */
const openDiscogs = () => fireEvent.click(screen.getAllByRole('button', { name: 'discogsAccount.title' })[0]);

describe('SettingsPage, Discogs section', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useDiscogsPending).mockReturnValue({ count: 0 } as never);
        vi.mocked(useNotifications).mockReturnValue({ count: 0, refresh: vi.fn() });
    });

    it('lists Discogs even when the server has no encryption key, and tells a member to ask an administrator', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue(unavailable);
        renderPage();

        openDiscogs();

        const notices = await screen.findAllByTestId('discogs-unavailable');
        expect(notices[0]).toHaveTextContent('discogsAccount.unavailableMember');
        expect(notices[0]).not.toHaveTextContent('wantlist.localStillWorks');
        expect(screen.queryByRole('link', { name: 'discogsAccount.unavailableDocs' })).not.toBeInTheDocument();
        expect(screen.queryByTestId('discogs-settings')).not.toBeInTheDocument();
    });

    it('tells an administrator what to set, with a link to the docs', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue(unavailable);
        renderPage({ isAdmin: true });

        openDiscogs();

        expect((await screen.findAllByTestId('discogs-unavailable'))[0]).toHaveTextContent('discogsAccount.unavailableAdmin');
        expect(screen.getAllByRole('link', { name: 'discogsAccount.unavailableDocs' })[0])
            .toHaveAttribute('href', expect.stringContaining('configuration.md#encryption_key'));
    });

    it('shows an administrator what is set and what is left: the encryption key, the Discogs API key and the server token', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue({ ...unavailable, setup: { apiKey: true, serverToken: false } } as DiscogsAccountStatus);
        renderPage({ isAdmin: true });

        openDiscogs();

        const rows = (await screen.findAllByTestId('discogs-setup'))[0].querySelectorAll('li');
        expect(rows).toHaveLength(3);
        expect(rows[0]).toHaveTextContent('ENCRYPTION_KEY');
        expect(rows[0]).toHaveTextContent('discogsAccount.setupKey');
        expect(rows[1]).toHaveTextContent('DISCOGS_KEY, DISCOGS_SECRET');
        expect(rows[1]).toHaveTextContent('discogsAccount.setupApiKeySet');
        expect(rows[2]).toHaveTextContent('DISCOGS_PAT');
        expect(rows[2]).toHaveTextContent('discogsAccount.setupPatMissing');
    });

    it('says when the Discogs API key is missing too, and when the server token is set', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue({ ...unavailable, setup: { apiKey: false, serverToken: true } } as DiscogsAccountStatus);
        renderPage({ isAdmin: true });

        openDiscogs();

        const rows = (await screen.findAllByTestId('discogs-setup'))[0].querySelectorAll('li');
        expect(rows[1]).toHaveTextContent('discogsAccount.setupApiKeyMissing');
        expect(rows[2]).toHaveTextContent('discogsAccount.setupPatSet');
    });

    it('never shows a member the setup, even if the server sent it', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue({ ...unavailable, setup: { apiKey: true, serverToken: true } } as DiscogsAccountStatus);
        renderPage();

        openDiscogs();

        expect((await screen.findAllByTestId('discogs-unavailable'))[0]).toHaveTextContent('discogsAccount.unavailableMember');
        expect(screen.queryByTestId('discogs-setup')).not.toBeInTheDocument();
        expect(screen.queryByText('DISCOGS_PAT', { exact: false })).not.toBeInTheDocument();
    });

    it('shows a spinner while the status loads, and an error with a retry when it cannot be loaded', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.mocked(getDiscogsAccount).mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce(unavailable);
        renderPage();

        openDiscogs();

        expect((await screen.findAllByText('discogsAccount.loadFailed')).length).toBeGreaterThan(0);
        fireEvent.click(screen.getAllByRole('button', { name: 'errors.retry' })[0]);
        expect((await screen.findAllByTestId('discogs-unavailable')).length).toBeGreaterThan(0);
        expect(screen.queryByText('discogsAccount.loadFailed')).not.toBeInTheDocument();
    });

    it('shows the connection controls when the server can store tokens', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue(available);
        renderPage();

        openDiscogs();

        expect((await screen.findAllByTestId('discogs-settings')).length).toBeGreaterThan(0);
        expect(screen.queryByTestId('discogs-unavailable')).not.toBeInTheDocument();
    });

    it('opens the section named by ?section=, on a phone too', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue(available);
        renderPage({ url: '/app/settings?section=discogs' });

        // Both layouts render the section: the phone one skips its menu grid.
        expect(await screen.findAllByTestId('discogs-settings')).toHaveLength(2);
        expect(screen.queryByTestId('profile')).not.toBeInTheDocument();
    });

    it('opens Profile for an unknown section', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue(available);
        renderPage({ url: '/app/settings?section=nope' });

        expect(await screen.findByTestId('profile')).toBeInTheDocument();
    });

    it('opens the Notifications section via ?section=notifications', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue(available);
        renderPage({ url: '/app/settings?section=notifications' });

        expect(await screen.findAllByTestId('notifications-settings')).toHaveLength(2);
    });

    it('centralizes Discogs sync and manual match counts on the Notifications badge and switches to Discogs from Notifications', async () => {
        vi.mocked(getDiscogsAccount).mockResolvedValue(available);
        vi.mocked(useDiscogsPending).mockReturnValue({ count: 3 } as never);
        vi.mocked(useNotifications).mockReturnValue({ count: 2, refresh: vi.fn() });
        renderPage({ url: '/app/settings?section=notifications' });

        expect(screen.getAllByLabelText('notifications.badge')).toHaveLength(1);
        expect(screen.getByLabelText('notifications.badge')).toHaveTextContent('5');

        fireEvent.click(screen.getAllByRole('button', { name: 'open-discogs' })[0]);
        expect((await screen.findAllByTestId('discogs-settings')).length).toBeGreaterThan(0);
    });
});
