import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import WantlistPage from './WantlistPage';
import { getWantlist, refreshWantlist, removeFromWantlist } from '../api/wantlist';
import { ApiError } from '../api/errors';
import { toastService } from '../utils/toast';
import type { WantItem, WantlistConnection } from '../types/wantlist.types';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));
vi.mock('../api/wantlist', () => ({ getWantlist: vi.fn(), refreshWantlist: vi.fn(), removeFromWantlist: vi.fn() }));
vi.mock('../hooks/useArtistSortPreference', () => ({ useArtistSortPreference: () => false }));
vi.mock('../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn() } }));

const want = (over: Partial<WantItem>): WantItem => ({
    _id: String(over.releaseId), releaseId: 1, artist: 'Artist', title: 'Title', formatDescriptions: [], genres: [], styles: [],
    dateAdded: '2024-01-01T00:00:00.000Z', origin: 'discogs', ...over
});
const symbolic = want({ releaseId: 1396918, masterId: 15896, artist: 'Death', title: 'Symbolic' });
const homogenic = want({ releaseId: 2, artist: 'Björk', title: 'Homogenic' });
const list = (wants: WantItem[], connection: WantlistConnection = 'connected') => ({ wants, connection });
const renderPage = () => render(<MemoryRouter><WantlistPage /></MemoryRouter>);

describe('WantlistPage', () => {
    beforeEach(() => vi.clearAllMocks());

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

    it('shows the empty state with a way to copy the Discogs wantlist, and reloads after it', async () => {
        vi.mocked(getWantlist).mockResolvedValueOnce(list([])).mockResolvedValueOnce(list([symbolic]));
        vi.mocked(refreshWantlist).mockResolvedValue({ added: 1, updated: 0, total: 1 });
        renderPage();

        fireEvent.click(await screen.findByRole('button', { name: /wantlist.refresh/ }));

        expect(await screen.findByText('Symbolic')).toBeInTheDocument();
        expect(toastService.success).toHaveBeenCalled();
    });

    it.each([
        [400, 'wantlist.notConnected'],
        [409, 'wantlist.busy'],
        [502, 'wantlist.refreshFailed']
    ])('explains a %i from the refresh', async (status, message) => {
        vi.mocked(getWantlist).mockResolvedValue(list([]));
        vi.mocked(refreshWantlist).mockRejectedValue(new ApiError({ status, message: 'x' }));
        renderPage();

        fireEvent.click(await screen.findByRole('button', { name: /wantlist.refresh/ }));

        await waitFor(() => expect(toastService.error).toHaveBeenCalledWith(message));
    });

    it('reports a failed load', async () => {
        vi.mocked(getWantlist).mockRejectedValue(new ApiError({ status: 500, message: 'x' }));

        renderPage();

        expect(await screen.findByRole('alert')).toHaveTextContent('wantlist.loadFailed');
    });

    describe('without a working Discogs connection', () => {
        it('offers no update button, and tells the user to connect Discogs in Settings', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([], 'notConnected'));

            renderPage();

            expect(await screen.findByTestId('wantlist-connection-hint')).toHaveTextContent('wantlist.connectHint');
            expect(screen.getByRole('link', { name: 'wantlist.connectInSettings' })).toHaveAttribute('href', '/app/settings');
            expect(screen.queryByRole('button', { name: /wantlist.refresh/ })).not.toBeInTheDocument();
        });

        it('asks to reconnect when Discogs rejected the stored token', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([], 'needsReconnect'));

            renderPage();

            expect(await screen.findByTestId('wantlist-connection-hint')).toHaveTextContent('wantlist.reconnectHint');
            expect(screen.getByRole('link', { name: 'wantlist.reconnectInSettings' })).toHaveAttribute('href', '/app/settings');
            expect(screen.queryByRole('button', { name: /wantlist.refresh/ })).not.toBeInTheDocument();
        });

        it('still shows the wants already copied, and keeps searching and the links working', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic], 'notConnected'));

            renderPage();

            expect(await screen.findByText('Symbolic')).toBeInTheDocument();
            expect(screen.getByRole('searchbox')).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /wantlist.refresh/ })).not.toBeInTheDocument();
        });

        it('shows no hint while connected', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([symbolic], 'connected'));

            renderPage();

            await screen.findByText('Symbolic');
            expect(screen.queryByTestId('wantlist-connection-hint')).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: /wantlist.refresh/ })).toBeInTheDocument();
        });

        it('stops offering the button when a refresh finds the account was disconnected meanwhile', async () => {
            vi.mocked(getWantlist).mockResolvedValue(list([], 'connected'));
            vi.mocked(refreshWantlist).mockRejectedValue(new ApiError({ status: 400, message: 'x' }));
            renderPage();

            fireEvent.click(await screen.findByRole('button', { name: /wantlist.refresh/ }));

            expect(await screen.findByTestId('wantlist-connection-hint')).toBeInTheDocument();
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
            expect(screen.getAllByText('wantlist.musivaultOnly')).toHaveLength(1);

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
});
