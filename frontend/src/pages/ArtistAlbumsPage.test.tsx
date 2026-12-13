import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import ArtistAlbumsPage from './ArtistAlbumsPage';
import { getArtistReleases } from '../api/discogs';
import { useCollectionData } from '../hooks/collection/useCollectionData';
import type { CollectionItem } from '../types/collection.types';
import type { ArtistAlbum } from '../types/discogs.types';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));
vi.mock('../api/discogs', () => ({ getArtistReleases: vi.fn() }));
vi.mock('../hooks/collection/useCollectionData', () => ({ useCollectionData: vi.fn() }));
vi.mock('../components/Common/BackButton', () => ({ default: () => null }));

const album = (id: number, title: string): ArtistAlbum => ({ id, title, year: 2003, thumb: '', type: 'master', category: 'album' });
const copy = (id: string, artist: string, title: string): CollectionItem => ({
    _id: id, album: { _id: `a${id}`, title, artist, cover_image: '', thumb: '', year: '2003', discogsId: Number(id) },
    format: { name: 'Vinyl', descriptions: ['LP'], text: '' }, addedAt: '2026-01-01'
});

const renderPage = () => render(
    <MemoryRouter initialEntries={['/app/artist/1']}>
        <Routes><Route path="/app/artist/:artistId" element={<ArtistAlbumsPage />} /></Routes>
    </MemoryRouter>
);

/** The card of a record, found by its title. */
const card = async (title: string) => (await screen.findByRole('heading', { name: title })).closest('[role="button"]') as HTMLElement;

describe('ArtistAlbumsPage, already in the collection', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        sessionStorage.clear();
        vi.mocked(getArtistReleases).mockResolvedValue({
            artist: { id: '1', name: 'Kill Your Idols', image: '' },
            albums: [album(10, 'Funeral For A Feeling'), album(11, 'Kill Your Idols / Crime In Stereo'), album(12, 'Salmon Swim Upstream')]
        });
    });

    it('marks the albums in the collection, a split stored under both artists included, and leaves the others alone', async () => {
        vi.mocked(useCollectionData).mockReturnValue({
            isLoading: false,
            collection: [
                copy('1', 'Kill Your Idols', 'Funeral For A Feeling'),
                copy('2', 'Kill Your Idols', 'Funeral For A Feeling'),
                copy('3', 'Kill Your Idols, Crime In Stereo', 'Kill Your Idols / Crime In Stereo'),
            ]
        } as never);
        renderPage();

        expect(within(await card('Funeral For A Feeling')).getByTestId('owned-badge')).toHaveTextContent('ownership.youOwn');
        expect(within(await card('Kill Your Idols / Crime In Stereo')).getByTestId('owned-badge')).toBeInTheDocument();
        expect(within(await card('Salmon Swim Upstream')).queryByTestId('owned-badge')).not.toBeInTheDocument();
    });

    it('shows no badges while the collection loads', async () => {
        vi.mocked(useCollectionData).mockReturnValue({ isLoading: true, collection: [copy('1', 'Kill Your Idols', 'Funeral For A Feeling')] } as never);
        renderPage();

        await card('Funeral For A Feeling');
        expect(screen.queryByTestId('owned-badge')).not.toBeInTheDocument();
    });
});

describe('ArtistAlbumsPage, releases that are not albums', () => {
    const other = (id: number, title: string): ArtistAlbum => ({ ...album(id, title), category: 'other' });
    const seven = (id: string, artist: string, title: string): CollectionItem => ({
        ...copy(id, artist, title), format: { name: 'Vinyl', descriptions: ['7"'], text: '' }
    });

    beforeEach(() => {
        vi.clearAllMocks();
        sessionStorage.clear();
        vi.mocked(getArtistReleases).mockResolvedValue({
            artist: { id: '1', name: 'Kill Your Idols', image: '' },
            albums: [
                album(10, 'Funeral For A Feeling'),
                { ...other(11, 'Funeral For A Feeling'), formats: ['Vinyl', '7"'] },
                other(12, 'Voorhees / Kill Your Idols'),
                other(13, 'Kill Your Idols / The Nerve Agents')
            ]
        });
    });

    it('shows one that is in the collection without "show all", and keeps the others hidden', async () => {
        vi.mocked(useCollectionData).mockReturnValue({
            isLoading: false,
            collection: [seven('3', 'Kill Your Idols', 'Funeral For A Feeling'), seven('4', 'Voorhees, Kill Your Idols', 'Voorhees / Kill Your Idols')]
        } as never);
        renderPage();

        await card('Voorhees / Kill Your Idols');
        expect(screen.getAllByRole('heading', { name: 'Funeral For A Feeling' })).toHaveLength(2);
        expect(screen.queryByRole('heading', { name: 'Kill Your Idols / The Nerve Agents' })).not.toBeInTheDocument();
    });

    it('hides them all, as before, while the collection holds none of them', async () => {
        vi.mocked(useCollectionData).mockReturnValue({ isLoading: false, collection: [] } as never);
        renderPage();

        await card('Funeral For A Feeling');
        expect(screen.getAllByRole('heading', { name: 'Funeral For A Feeling' })).toHaveLength(1);
        expect(screen.queryByRole('heading', { name: 'Voorhees / Kill Your Idols' })).not.toBeInTheDocument();
    });
});
