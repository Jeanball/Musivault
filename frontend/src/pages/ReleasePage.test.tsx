import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ReleasePage from './ReleasePage';
import { addToCollection, rematchAlbum } from '../api/collection';
import { getRelease } from '../api/discogs';
import { useCollectionData } from '../hooks/collection/useCollectionData';
import { getPreferences } from '../api/preferences';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import type { AlbumDetails } from '../types/album.types';
import type { CollectionItem } from '../types/collection.types';

const navigate = vi.fn();
const refreshNotifications = vi.fn().mockResolvedValue(undefined);

import { getWantStatus, removeFromWantlist } from '../api/wantlist';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('react-router', () => ({
    useParams: vi.fn(),
    useNavigate: vi.fn(),
    useSearchParams: vi.fn(),
    Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('../api/discogs', () => ({ getRelease: vi.fn() }));
vi.mock('../api/collection', () => ({ addToCollection: vi.fn(), rematchAlbum: vi.fn() }));
vi.mock('../context/useNotifications', () => ({ useNotifications: () => ({ count: 0, refresh: refreshNotifications }) }));
vi.mock('../api/preferences', () => ({ getPreferences: vi.fn() }));
vi.mock('../api/wantlist', () => ({ getWantStatus: vi.fn(), removeFromWantlist: vi.fn() }));
vi.mock('../components/Wantlist/WantlistButton', () => ({ default: () => null }));
vi.mock('../hooks/collection/useCollectionData', () => ({ useCollectionData: vi.fn() }));
vi.mock('../hooks/useReleasePrice', () => ({ useReleasePrice: () => ({ price: 10, isLoading: false }) }));
vi.mock('../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../components/Modal/ConfirmAddModal', () => ({
    default: ({ isOpen, onConfirm }: { isOpen: boolean; onConfirm: (m: string | null, s: string | null) => void }) =>
        isOpen ? <button onClick={() => onConfirm(null, null)}>confirm-add</button> : null,
}));
vi.mock('../components/Common/BackButton', () => ({ default: () => null }));
vi.mock('../components/Common/PageLoadError', () => ({ default: () => null }));

const album: AlbumDetails = {
    discogsId: 123,
    title: 'Kind of Blue',
    artist: 'Miles Davis',
    year: '1959',
    thumb: '/thumb.jpg',
    cover_image: '/cover.jpg',
    availableFormats: [{ name: 'Vinyl', descriptions: ['LP'], text: 'Vinyl LP' }],
};

describe('ReleasePage add', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useParams).mockReturnValue({ releaseId: '123' });
        vi.mocked(useNavigate).mockReturnValue(navigate);
        vi.mocked(useSearchParams).mockReturnValue([new URLSearchParams(), vi.fn()]);
        vi.mocked(getRelease).mockResolvedValue(album);
        vi.mocked(getPreferences).mockResolvedValue({} as never);
        vi.mocked(addToCollection).mockResolvedValue({ item: { _id: 'item-9' } } as never);
        vi.mocked(getWantStatus).mockResolvedValue(null);
        vi.mocked(useCollectionData).mockReturnValue({ refreshCollection: vi.fn(), collection: [], isLoading: false } as never);
    });

    it('opens the edit form for the newly added Discogs album', async () => {
        render(<ReleasePage />);

        fireEvent.click(await screen.findByRole('button', { name: /Vinyl/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'confirm-add' }));

        await waitFor(() => expect(addToCollection).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(navigate).toHaveBeenCalledWith('/app/album/item-9?edit=discogs'));
    });

    it('asks about a wanted release before leaving, and opens the edit form once answered', async () => {
        vi.mocked(getWantStatus).mockResolvedValue({ _id: 'w1', origin: 'musivault' });
        vi.mocked(removeFromWantlist).mockResolvedValue();
        render(<ReleasePage />);

        fireEvent.click(await screen.findByRole('button', { name: /Vinyl/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'confirm-add' }));

        const remove = await screen.findByText('wantlist.remove');
        expect(navigate).not.toHaveBeenCalled();
        fireEvent.click(remove);

        await waitFor(() => expect(navigate).toHaveBeenCalledWith('/app/album/item-9?edit=discogs'));
        expect(getWantStatus).toHaveBeenCalledWith(123);
        expect(removeFromWantlist).toHaveBeenCalledWith('w1');
    });

    it('stays on the page when the add fails', async () => {
        vi.mocked(addToCollection).mockRejectedValue(new Error('duplicate'));
        render(<ReleasePage />);

        fireEvent.click(await screen.findByRole('button', { name: /Vinyl/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'confirm-add' }));

        await waitFor(() => expect(addToCollection).toHaveBeenCalledTimes(1));
        expect(navigate).not.toHaveBeenCalled();
    });
});

describe('ReleasePage details', () => {
    const detailed: AlbumDetails = {
        ...album,
        year: '2009',
        country: 'US',
        released: '2009-11-03',
        genres: ['Rock'],
        styles: ['Thrash'],
        labels: [{ discogsId: 5, name: 'American Recordings', catno: '2-519 05' }, { name: 'Sony', catno: 'none' }],
        tracklist: [
            { position: 'A1', title: 'World Painted Blood', duration: '5:39', artist: '' },
            { position: 'A2', title: 'Unit 731', duration: '', artist: '' },
        ],
    };

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useParams).mockReturnValue({ releaseId: '123' });
        vi.mocked(useNavigate).mockReturnValue(navigate);
        vi.mocked(useSearchParams).mockReturnValue([new URLSearchParams(), vi.fn()]);
        vi.mocked(getPreferences).mockResolvedValue({} as never);
        vi.mocked(useCollectionData).mockReturnValue({ refreshCollection: vi.fn(), collection: [], isLoading: false } as never);
    });

    it('shows the labels with catalogue numbers, country, release date, genres and styles', async () => {
        vi.mocked(getRelease).mockResolvedValue(detailed);
        render(<ReleasePage />);

        const details = await screen.findByTestId('release-details');
        expect(details).toHaveTextContent('American Recordings');
        expect(details).toHaveTextContent('2-519 05');
        // A catalogue number Discogs fills with "none" is not shown.
        expect(details).toHaveTextContent('Sony');
        expect(details).not.toHaveTextContent('none');
        expect(details).toHaveTextContent('album.country');
        expect(details).toHaveTextContent('US');
        expect(details).toHaveTextContent('November 3, 2009');
        expect(details).toHaveTextContent('Rock');
        expect(details).toHaveTextContent('Thrash');
    });

    it('links to the release on Discogs and to a Spotify search, without the Discogs "(n)" suffix on the artist', async () => {
        vi.mocked(getRelease).mockResolvedValue({ ...detailed, discogsId: 2391145, artist: 'Death (2)', title: 'Symbolic' });
        render(<ReleasePage />);

        expect(await screen.findByRole('link', { name: 'album.viewOnDiscogs' })).toHaveAttribute('href', 'https://www.discogs.com/release/2391145');
        expect(screen.getByRole('link', { name: 'album.listenOnSpotify' })).toHaveAttribute('href', 'https://open.spotify.com/search/Death%20Symbolic');
    });

    it('lists the tracks with position and duration', async () => {
        vi.mocked(getRelease).mockResolvedValue(detailed);
        render(<ReleasePage />);

        expect(await screen.findByText('World Painted Blood')).toBeInTheDocument();
        expect(screen.getByText('A1')).toBeInTheDocument();
        expect(screen.getByText('5:39')).toBeInTheDocument();
        expect(screen.getByText('Unit 731')).toBeInTheDocument();
        expect(screen.getByText('album.tracklist', { exact: false })).toHaveTextContent('(2)');
    });

    it('uses the year when Discogs gives an empty release date such as 0000-00-00', async () => {
        vi.mocked(getRelease).mockResolvedValue({ ...album, year: '1959', released: '0000-00-00' });
        render(<ReleasePage />);

        expect(await screen.findByTestId('release-details')).toHaveTextContent('1959');
        expect(screen.getByTestId('release-details')).not.toHaveTextContent('0000');
    });

    it('falls back to the year when Discogs has no release date, and leaves out what it does not have', async () => {
        vi.mocked(getRelease).mockResolvedValue({ ...album, year: '1959' });
        render(<ReleasePage />);

        const details = await screen.findByTestId('release-details');
        expect(details).toHaveTextContent('1959');
        expect(details).not.toHaveTextContent('album.country');
        expect(details).not.toHaveTextContent('album.label');
        expect(screen.queryByText('album.tracklist', { exact: false })).not.toBeInTheDocument();
    });

    it('offers a link to all versions when the release belongs to a master', async () => {
        vi.mocked(getRelease).mockResolvedValue({ ...album, master_id: 42 });
        render(<ReleasePage />);

        expect(await screen.findByRole('link', { name: 'release.viewAllVersions' })).toHaveAttribute('href', '/app/master/42');
    });

    it('omits the all-versions link for standalone releases without a master', async () => {
        vi.mocked(getRelease).mockResolvedValue({ ...album, master_id: undefined });
        render(<ReleasePage />);

        await screen.findByTestId('release-details');
        expect(screen.queryByRole('link', { name: 'release.viewAllVersions' })).not.toBeInTheDocument();
    });
});

describe('ReleasePage, already in the collection', () => {
    const copy = (id: string, discogsId: number | undefined, format = { name: 'Vinyl', descriptions: ['LP'], text: 'Vinyl LP' }): CollectionItem => ({
        _id: id, album: { _id: `a${id}`, title: 'Kind of Blue', artist: 'Miles Davis', cover_image: '', thumb: '', year: '1959', discogsId },
        format, addedAt: '2026-01-01'
    });
    const withCollection = (collection: CollectionItem[], isLoading = false) =>
        vi.mocked(useCollectionData).mockReturnValue({ refreshCollection: vi.fn(), collection, isLoading } as never);

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useParams).mockReturnValue({ releaseId: '123' });
        vi.mocked(useNavigate).mockReturnValue(navigate);
        vi.mocked(useSearchParams).mockReturnValue([new URLSearchParams(), vi.fn()]);
        vi.mocked(getRelease).mockResolvedValue(album);
        vi.mocked(getPreferences).mockResolvedValue({} as never);
    });

    it('says the release is in the collection, links to the copy, and does not offer to add that format again', async () => {
        withCollection([copy('c1', 123)]);
        render(<ReleasePage />);

        const notice = await screen.findByTestId('owned-notice');
        expect(notice).toHaveTextContent('wantlist.inCollection');
        expect(notice.querySelector('a')).toHaveAttribute('href', '/app/album/c1');
        expect(screen.getByRole('button', { name: /Vinyl/ })).toBeDisabled();
        expect(screen.getByTestId('owned-badge')).toBeInTheDocument();
    });

    it('still offers a format of the release that is not in the collection yet', async () => {
        withCollection([copy('c1', 123, { name: 'CD', descriptions: ['Album'], text: '' })]);
        render(<ReleasePage />);

        await screen.findByTestId('owned-notice');
        expect(screen.getByRole('button', { name: /Vinyl/ })).toBeEnabled();
    });

    it('mentions another pressing of the same album as a guess, and still lets this one be added', async () => {
        withCollection([copy('c2', 999)]);
        render(<ReleasePage />);

        const notice = await screen.findByTestId('owned-notice');
        expect(notice).toHaveTextContent('wantlist.otherPressing');
        expect(notice).toHaveTextContent('ownership.guessHint');
        expect(screen.getByRole('button', { name: /Vinyl/ })).toBeEnabled();
    });

    it('does not call a 7" another pressing of an LP release', async () => {
        withCollection([copy('c2', 999, { name: 'Vinyl', descriptions: ['7"'], text: '' })]);
        render(<ReleasePage />);

        await screen.findByRole('button', { name: /Vinyl/ });
        expect(screen.queryByTestId('owned-notice')).not.toBeInTheDocument();
    });

    it('shows nothing about ownership for a record that is not in the collection, or while the collection loads', async () => {
        withCollection([]);
        const { unmount } = render(<ReleasePage />);
        await screen.findByRole('button', { name: /Vinyl/ });
        expect(screen.queryByTestId('owned-notice')).not.toBeInTheDocument();
        unmount();

        withCollection([copy('c1', 123)], true);
        render(<ReleasePage />);
        await screen.findByRole('button', { name: /Vinyl/ });
        expect(screen.queryByTestId('owned-notice')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Vinyl/ })).toBeEnabled();
    });
});

describe('ReleasePage rematch mode', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useParams).mockReturnValue({ releaseId: '123' });
        vi.mocked(useNavigate).mockReturnValue(navigate);
        vi.mocked(useSearchParams).mockReturnValue([new URLSearchParams('rematchItemId=manual-7&format=Vinyl'), vi.fn()]);
        vi.mocked(getRelease).mockResolvedValue({ ...album, master_id: 456 });
        vi.mocked(getPreferences).mockResolvedValue({} as never);
        vi.mocked(rematchAlbum).mockResolvedValue(undefined);
        vi.mocked(useCollectionData).mockReturnValue({ refreshCollection: vi.fn(), collection: [], isLoading: false } as never);
    });

    it('shows the rematch banner, links to master versions in rematch mode, and rematches directly on format click', async () => {
        render(<ReleasePage />);

        expect(await screen.findByTestId('rematch-banner')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'release.viewAllVersions' }))
            .toHaveAttribute('href', '/app/master/456?rematchItemId=manual-7&format=Vinyl');

        fireEvent.click(screen.getByRole('button', { name: /Vinyl/ }));

        await waitFor(() => {
            expect(rematchAlbum).toHaveBeenCalledWith('manual-7', {
                newDiscogsId: 123,
                format: album.availableFormats![0],
            });
            expect(refreshNotifications).toHaveBeenCalled();
            expect(navigate).toHaveBeenCalledWith('/app/album/manual-7', {
                replace: true,
                state: { backTo: '/app/collection' },
            });
        });
        expect(addToCollection).not.toHaveBeenCalled();
    });
});
