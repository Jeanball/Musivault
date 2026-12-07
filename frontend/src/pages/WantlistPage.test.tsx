import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router';
import WantlistPage from './WantlistPage';
import { getWantlist, removeFromWantlist, startPriceCheck } from '../api/wantlist';
import { ApiError } from '../api/errors';
import { toastService } from '../utils/toast';
import type { PriceCheck, WantItem, WantlistConnection } from '../types/wantlist.types';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));
vi.mock('../api/wantlist', () => ({ getWantlist: vi.fn(), removeFromWantlist: vi.fn(), startPriceCheck: vi.fn() }));
vi.mock('../hooks/useArtistSortPreference', () => ({ useArtistSortPreference: () => false }));
vi.mock('../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn() } }));

const want = (over: Partial<WantItem>): WantItem => ({
    _id: String(over.releaseId), releaseId: 1, artist: 'Artist', title: 'Title', formatDescriptions: [], genres: [], styles: [],
    dateAdded: '2024-01-01T00:00:00.000Z', origin: 'discogs', ...over
});
const symbolic = want({ releaseId: 1396918, masterId: 15896, artist: 'Death', title: 'Symbolic' });
const homogenic = want({ releaseId: 2, artist: 'Björk', title: 'Homogenic' });
const list = (wants: WantItem[], connection: WantlistConnection = 'connected', priceCheck: PriceCheck | null = null) => ({ wants, connection, priceCheck });
const check = (over: Partial<PriceCheck>): PriceCheck => ({ status: 'running', done: 0, total: 2, startedAt: '2026-12-04T10:00:00.000Z', ...over });
/** Rendered under an outlet, as in the app, which says whether the user is an administrator. */
const renderPage = (isAdmin = false) => render(
    <MemoryRouter>
        <Routes>
            <Route element={<Outlet context={{ isAdmin }} />}>
                <Route path="/" element={<WantlistPage />} />
            </Route>
        </Routes>
    </MemoryRouter>
);

describe('WantlistPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        sessionStorage.clear();
    });

    it('lists the wants with links to their copies for sale on Discogs', async () => {
        vi.mocked(getWantlist).mockResolvedValue(list([symbolic, homogenic]));

        renderPage();

        expect(await screen.findByText('Symbolic')).toBeInTheDocument();
        const forSale = screen.getAllByRole('link', { name: /wantlist.copiesForSale/ });
        expect(forSale[0]).toHaveAttribute('href', expect.stringMatching(/^https:\/\/www\.discogs\.com\/sell\/release\/\d+/));
        expect(forSale[0]).toHaveAttribute('target', '_blank');
        expect(forSale[0]).toHaveAttribute('rel', expect.stringContaining('noopener'));
    });

    it('offers the all-pressings link only for a want with a master', async () => {
        vi.mocked(getWantlist).mockResolvedValue(list([symbolic, homogenic]));

        renderPage();

        await screen.findByText('Symbolic');
        const links = screen.getAllByRole('link', { name: /wantlist.allPressings/ });
        expect(links).toHaveLength(1);
        expect(links[0]).toHaveAttribute('href', 'https://www.discogs.com/sell/list?master_id=15896&sort=price%2Casc');
    });

    it('filters the list as the user types', async () => {
        vi.mocked(getWantlist).mockResolvedValue(list([symbolic, homogenic]));
        renderPage();
        await screen.findByText('Symbolic');

        fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'bjork' } });

        await waitFor(() => expect(screen.queryByText('Symbolic')).not.toBeInTheDocument());
        expect(screen.getByText('Homogenic')).toBeInTheDocument();
    });

    it('says so when nothing matches the search', async () => {
        vi.mocked(getWantlist).mockResolvedValue(list([symbolic]));
        renderPage();
        await screen.findByText('Symbolic');

        fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });

        expect(await screen.findByText('wantlist.noMatches')).toBeInTheDocument();
    });

    it('sends a connected user with an empty wantlist to "Check now" in Settings', async () => {
        vi.mocked(getWantlist).mockResolvedValue(list([], 'connected'));

        renderPage();

        expect(await screen.findByText('wantlist.empty')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'wantlist.checkInSettings' })).toHaveAttribute('href', '/app/settings?section=discogs');
    });

    it('reports a failed load', async () => {
        vi.mocked(getWantlist).mockRejectedValue(new ApiError({ status: 500, message: 'x' }));

        renderPage();

        expect(await screen.findByRole('alert')).toHaveTextContent('wantlist.loadFailed');
    });

    describe('without a working Discogs connection', () => {
        it('offers no link to Check now, and tells the user to connect Discogs in Settings', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([], 'notConnected'));

            renderPage();

            expect(await screen.findByTestId('wantlist-connection-hint')).toHaveTextContent('wantlist.connectHint');
            expect(screen.getByRole('link', { name: 'wantlist.connectInSettings' })).toHaveAttribute('href', '/app/settings?section=discogs');
            expect(screen.queryByRole('link', { name: 'wantlist.checkInSettings' })).not.toBeInTheDocument();
        });

        it('asks to reconnect when Discogs rejected the stored token', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([], 'needsReconnect'));

            renderPage();

            expect(await screen.findByTestId('wantlist-connection-hint')).toHaveTextContent('wantlist.reconnectHint');
            expect(screen.getByRole('link', { name: 'wantlist.reconnectInSettings' })).toHaveAttribute('href', '/app/settings?section=discogs');
            expect(screen.queryByRole('link', { name: 'wantlist.checkInSettings' })).not.toBeInTheDocument();
        });

        it('still shows the wants already copied, and keeps searching and the links working', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic], 'notConnected'));

            renderPage();

            expect(await screen.findByText('Symbolic')).toBeInTheDocument();
            expect(screen.getByRole('searchbox')).toBeInTheDocument();
            expect(screen.queryByRole('link', { name: 'wantlist.checkInSettings' })).not.toBeInTheDocument();
        });

        it('tells a member that Discogs is not turned on here and to ask an administrator, without a Settings link', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([], 'unavailable'));

            renderPage();

            const notice = await screen.findByTestId('discogs-unavailable');
            expect(notice).toHaveTextContent('discogsAccount.unavailableMember');
            expect(notice).toHaveTextContent('wantlist.localStillWorks');
            expect(notice).not.toHaveTextContent('discogsAccount.unavailableAdmin');
            expect(screen.queryByRole('link', { name: 'discogsAccount.unavailableDocs' })).not.toBeInTheDocument();
            expect(screen.queryByRole('link', { name: 'wantlist.connectInSettings' })).not.toBeInTheDocument();
            expect(screen.getByText('wantlist.emptyUnavailable')).toBeInTheDocument();
        });

        it('tells an administrator to set ENCRYPTION_KEY, with a link to the docs', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic], 'unavailable'));

            renderPage(true);

            const notice = await screen.findByTestId('discogs-unavailable');
            expect(notice).toHaveTextContent('discogsAccount.unavailableAdmin');
            expect(screen.getByRole('link', { name: 'discogsAccount.unavailableDocs' }))
                .toHaveAttribute('href', expect.stringContaining('configuration.md#encryption_key'));
        });

        it('shows no hint while connected', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic], 'connected'));

            renderPage();

            await screen.findByText('Symbolic');
            expect(screen.queryByTestId('wantlist-connection-hint')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /wantlist.refresh/ })).not.toBeInTheDocument();
        });
    });

    describe('wants kept only in Musivault', () => {
        const local = want({ releaseId: 7, artist: 'Shelter', title: 'Quest For Certainty', origin: 'musivault' });

        it('marks them, and lets the user remove one', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic, local]));
            vi.mocked(removeFromWantlist).mockResolvedValue();
            renderPage();
            await screen.findByText('Quest For Certainty');
            const badged = screen.getAllByTestId('want-card').filter(card => within(card).queryByText('wantlist.musivaultOnly'));
            expect(badged).toHaveLength(1);
            expect(badged[0]).toHaveTextContent('Quest For Certainty');

            fireEvent.click(screen.getByRole('button', { name: 'wantlist.removeFromList' }));

            await waitFor(() => expect(screen.queryByText('Quest For Certainty')).not.toBeInTheDocument());
            expect(removeFromWantlist).toHaveBeenCalledWith(local._id);
            expect(screen.getByText('Symbolic')).toBeInTheDocument();
        });

        it('keeps the want and says so when the removal fails', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([local]));
            vi.mocked(removeFromWantlist).mockRejectedValue(new ApiError({ status: 500, message: 'x' }));
            renderPage();
            await screen.findByText('Quest For Certainty');

            fireEvent.click(screen.getByRole('button', { name: 'wantlist.removeFromList' }));

            await waitFor(() => expect(toastService.error).toHaveBeenCalledWith('wantlist.removeFailed'));
            expect(screen.getByText('Quest For Certainty')).toBeInTheDocument();
        });

        it('has no remove button on a want copied from Discogs', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic]));
            renderPage();
            await screen.findByText('Symbolic');

            expect(screen.queryByRole('button', { name: 'wantlist.removeFromList' })).not.toBeInTheDocument();
            expect(screen.queryByText('wantlist.musivaultOnly')).not.toBeInTheDocument();
        });
    });

    describe('prices', () => {
        const priced = want({ releaseId: 5, artist: 'Death', title: 'Human', market: { forSale: 3, lowest: 85, currency: 'EUR', checkedAt: '2026-12-04T10:00:00.000Z' } });
        const unpriced = want({ releaseId: 6, artist: 'Death', title: 'Leprosy', market: { forSale: 0, checkedAt: '2026-12-04T10:00:00.000Z' } });

        it('shows the number for sale and the lowest price, or that nothing is for sale', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([priced, unpriced, symbolic]));
            renderPage();
            await screen.findByText('Human');

            const lines = screen.getAllByTestId('want-market').map(line => line.textContent);
            expect(lines).toHaveLength(2);
            // The mocked `t` returns keys, so the line carries the count and price keys, not their text.
            expect(lines).toContain('wantlist.forSale · wantlist.fromPrice');
            expect(lines).toContain('wantlist.noneForSale');
        });

        it('says when the prices were checked and what they are', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([priced]));
            renderPage();

            expect(await screen.findByTestId('prices-note')).toHaveTextContent('wantlist.pricesNote');
        });

        it('shows no price note before the first check', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic]));
            renderPage();
            await screen.findByText('Symbolic');

            expect(screen.queryByTestId('prices-note')).not.toBeInTheDocument();
        });

        it('starts a check and shows its progress while it runs', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic]));
            vi.mocked(startPriceCheck).mockResolvedValue(check({ status: 'queued' }));
            renderPage();

            fireEvent.click(await screen.findByRole('button', { name: /wantlist.checkPrices/ }));

            expect(await screen.findByRole('button', { name: /wantlist.checkingPrices/ })).toBeDisabled();
            expect(startPriceCheck).toHaveBeenCalledOnce();
        });

        it('picks up a check that is already running when the page opens, and reads the prices as they arrive', async () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            try {
                vi.mocked(getWantlist)
                    .mockResolvedValueOnce(list([symbolic], 'connected', check({ done: 0 })))
                    .mockResolvedValue(list([{ ...symbolic, market: { forSale: 2, lowest: 40, currency: 'USD', checkedAt: '2026-12-04T10:01:00.000Z' } }], 'connected', check({ status: 'completed', done: 1, total: 1 })));
                renderPage();
                expect(await screen.findByRole('button', { name: /wantlist.checkingPrices/ })).toBeDisabled();

                await vi.advanceTimersByTimeAsync(3100);

                expect(await screen.findByTestId('want-market')).toBeInTheDocument();
                expect(toastService.success).toHaveBeenCalledWith('wantlist.pricesUpdated');
                expect(screen.getByRole('button', { name: /wantlist.checkPrices/ })).toBeEnabled();
            } finally {
                vi.useRealTimers();
            }
        });

        it('says so when the check stopped, and keeps the prices it found', async () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            try {
                vi.mocked(getWantlist)
                    .mockResolvedValueOnce(list([priced], 'connected', check({})))
                    .mockResolvedValue(list([priced], 'connected', check({ status: 'error', errorCode: 'failed' })));
                renderPage();
                await screen.findByText('Human');

                await vi.advanceTimersByTimeAsync(3100);

                await waitFor(() => expect(toastService.error).toHaveBeenCalledWith('wantlist.priceCheckFailed'));
                expect(screen.getByText('Human')).toBeInTheDocument();
            } finally {
                vi.useRealTimers();
            }
        });

        it.each([
            [409, 'wantlist.priceCheckReconnect'],
            [400, 'wantlist.priceCheckUnavailable'],
            [500, 'wantlist.priceCheckFailed']
        ])('explains a %i when the check cannot start', async (status, message) => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic]));
            vi.mocked(startPriceCheck).mockRejectedValue(new ApiError({ status, message: 'x' }));
            renderPage();

            fireEvent.click(await screen.findByRole('button', { name: /wantlist.checkPrices/ }));

            await waitFor(() => expect(toastService.error).toHaveBeenCalledWith(message));
            expect(screen.getByRole('button', { name: /wantlist.checkPrices/ })).toBeEnabled();
        });

        it('offers the price check without a Discogs connection: prices need no account', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic], 'notConnected'));
            renderPage();

            expect(await screen.findByRole('button', { name: /wantlist.checkPrices/ })).toBeEnabled();
        });
    });

    describe('filters', () => {
        const cd = want({ releaseId: 21, artist: 'Björk', title: 'Homogenic', format: 'CD' });
        const vinyl = want({ releaseId: 22, artist: 'Death', title: 'Symbolic', format: 'Vinyl', market: { forSale: 2, lowest: 40, currency: 'EUR', checkedAt: '2026-12-04T10:00:00.000Z' } });
        const local = want({ releaseId: 23, artist: 'Shelter', title: 'Local one', format: 'Vinyl', origin: 'musivault' });

        it('filters by format', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([cd, vinyl]));
            renderPage();
            await screen.findByText('Homogenic');

            fireEvent.change(screen.getByRole('combobox', { name: 'wantlist.format' }), { target: { value: 'CD' } });

            expect(screen.getByText('Homogenic')).toBeInTheDocument();
            expect(screen.queryByText('Symbolic')).not.toBeInTheDocument();
        });

        it('shows only wants with copies for sale once a price check has run', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([cd, vinyl]));
            renderPage();
            await screen.findByText('Homogenic');

            fireEvent.click(screen.getByRole('checkbox', { name: 'wantlist.forSaleOnly' }));

            expect(screen.queryByText('Homogenic')).not.toBeInTheDocument();
            expect(screen.getByText('Symbolic')).toBeInTheDocument();
        });

        it('shows only the wants kept in Musivault', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([cd, local]));
            renderPage();
            await screen.findByText('Homogenic');

            fireEvent.click(screen.getByRole('checkbox', { name: 'wantlist.musivaultOnly' }));

            expect(screen.queryByText('Homogenic')).not.toBeInTheDocument();
            expect(screen.getByText('Local one')).toBeInTheDocument();
        });

        it('offers only the filters that could change something', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic]));
            renderPage();
            await screen.findByText('Symbolic');

            expect(screen.queryByRole('combobox', { name: 'wantlist.format' })).not.toBeInTheDocument();
            expect(screen.queryByRole('checkbox', { name: 'wantlist.forSaleOnly' })).not.toBeInTheDocument();
            expect(screen.queryByRole('checkbox', { name: 'wantlist.musivaultOnly' })).not.toBeInTheDocument();
        });
    });

    describe('sorting', () => {
        const a = want({ releaseId: 31, artist: 'Alpha', title: 'First', dateAdded: '2024-01-01T00:00:00.000Z' });
        const b = want({ releaseId: 32, artist: 'Beta', title: 'Second', dateAdded: '2025-01-01T00:00:00.000Z' });
        const titlesOnPage = () => screen.getAllByTestId('want-card').map(card => within(card).getByRole('heading').textContent);

        it('starts with the newest wants first, and offers the same columns as the collection', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([a, b]));
            renderPage();
            await screen.findByText('First');

            expect(titlesOnPage()).toEqual(['Second', 'First']);
            const options = within(screen.getByRole('combobox', { name: 'wantlist.sortBy' })).getAllByRole('option').map(o => (o as HTMLOptionElement).value);
            expect(options).toEqual(['added', 'artist', 'title', 'year', 'format', 'label', 'price']);
        });

        it('reverses the order with the direction button', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([a, b]));
            renderPage();
            await screen.findByText('First');

            fireEvent.click(screen.getByRole('button', { name: 'wantlist.sortDescending' }));

            expect(titlesOnPage()).toEqual(['First', 'Second']);
            expect(screen.getByRole('button', { name: 'wantlist.sortAscending' })).toBeInTheDocument();
        });

        it('starts a new column in its natural direction', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([a, b]));
            renderPage();
            await screen.findByText('First');

            fireEvent.change(screen.getByRole('combobox', { name: 'wantlist.sortBy' }), { target: { value: 'artist' } });

            expect(titlesOnPage()).toEqual(['First', 'Second']);
            expect(screen.getByRole('button', { name: 'wantlist.sortAscending' })).toBeInTheDocument();
        });

        it('remembers the sort for the session, like the collection', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([a, b]));
            const first = renderPage();
            await screen.findByText('First');
            fireEvent.change(screen.getByRole('combobox', { name: 'wantlist.sortBy' }), { target: { value: 'title' } });
            fireEvent.click(screen.getByRole('button', { name: 'wantlist.sortAscending' }));
            first.unmount();

            renderPage();
            await screen.findByText('First');

            expect(titlesOnPage()).toEqual(['Second', 'First']);
            expect(screen.getByRole('combobox', { name: 'wantlist.sortBy' })).toHaveValue('title');
        });

        it('ignores a sort saved in an unknown shape', async () => {
            sessionStorage.setItem('musivault_wantlist_sort', '{"sort":"bogus","order":"sideways"}');
            vi.mocked(getWantlist).mockResolvedValue(list([a, b]));
            renderPage();
            await screen.findByText('First');

            expect(screen.getByRole('combobox', { name: 'wantlist.sortBy' })).toHaveValue('added');
        });
    });

    describe('ownership', () => {
        const owned = want({ releaseId: 61, artist: 'Biohazard', title: 'How It Is', owned: { itemId: 'item-7', copies: [{ mediaCondition: 'VG+', sleeveCondition: 'VG' }] } });
        const other = want({ releaseId: 62, artist: 'Death', title: 'Symbolic', otherPressings: 1 });
        const plain = want({ releaseId: 63, artist: 'Alpha', title: 'Plain' });

        it('says which wants are already in the collection, with the condition and a link to the copy', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([owned, plain]));
            renderPage();
            await screen.findByText('How It Is');

            const badge = screen.getByTestId('want-ownership');
            expect(badge).toHaveTextContent('wantlist.inCollection · VG+ / VG');
            expect(within(badge).getByRole('link')).toHaveAttribute('href', '/app/album/item-7');
            expect(screen.getAllByTestId('want-ownership')).toHaveLength(1);
        });

        it('says when another pressing of the album is owned, without linking', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([other]));
            renderPage();
            await screen.findByText('Symbolic');

            const badge = screen.getByTestId('want-ownership');
            expect(badge).toHaveTextContent('wantlist.otherPressing');
            expect(within(badge).queryByRole('link')).not.toBeInTheDocument();
        });

        it('never removes a want that is owned: a better copy may still be wanted', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([owned]));
            renderPage();
            await screen.findByText('How It Is');

            expect(screen.queryByRole('button', { name: 'wantlist.removeFromList' })).not.toBeInTheDocument();
        });

        it('hides the owned wants on request, and offers that only when there are some', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([owned, plain]));
            renderPage();
            await screen.findByText('How It Is');

            fireEvent.click(screen.getByRole('checkbox', { name: 'wantlist.hideOwned' }));

            expect(screen.queryByText('How It Is')).not.toBeInTheDocument();
            expect(screen.getByText('Plain')).toBeInTheDocument();
        });

        it('has no hide switch when nothing is owned', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([plain]));
            renderPage();
            await screen.findByText('Plain');

            expect(screen.queryByRole('checkbox', { name: 'wantlist.hideOwned' })).not.toBeInTheDocument();
        });
    });
});
