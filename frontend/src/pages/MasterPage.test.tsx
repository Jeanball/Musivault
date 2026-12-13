import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import MasterPage from './MasterPage';
import { getMasterVersions, getRelease } from '../api/discogs';
import { addToCollection, rematchAlbum } from '../api/collection';
import { addToWantlist, getWantlist, removeFromWantlist } from '../api/wantlist';
import type { AlbumDetails } from '../types/album.types';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));
vi.mock('../api/discogs', () => ({ getMasterVersions: vi.fn(), getRelease: vi.fn() }));
vi.mock('../api/collection', () => ({ addToCollection: vi.fn(), rematchAlbum: vi.fn() }));
vi.mock('../api/wantlist', () => ({ getWantlist: vi.fn(), addToWantlist: vi.fn(), removeFromWantlist: vi.fn() }));
vi.mock('../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn() } }));

const version = (id: number) => ({ id, title: 'World Painted Blood', format: 'LP', label: 'American', country: 'US', released: '2009', majorFormat: 'Vinyl' });
const release = (discogsId: number): AlbumDetails => ({
    discogsId, title: 'World Painted Blood', artist: 'Slayer', year: '2009', thumb: '', cover_image: '',
    availableFormats: [{ name: 'Vinyl', descriptions: [`LP ${discogsId}`], text: '' }]
});

const renderPage = (url = '/app/master/1') => render(
    <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="/app/master/:masterId" element={<MasterPage />} /></Routes>
    </MemoryRouter>
);

describe('MasterPage, wantlist', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: {}, countryCounts: {},
            versions: [version(101), version(102), version(103)]
        });
        vi.mocked(getRelease).mockImplementation(async id => release(Number(id)));
        // No Discogs connection and no encryption key: the wantlist is still the user's own.
        vi.mocked(getWantlist).mockResolvedValue({
            connection: 'unavailable', priceCheck: null,
            wants: [{ _id: 'w102', releaseId: 102, origin: 'musivault' }, { _id: 'w103', releaseId: 103, origin: 'discogs' }]
        } as never);
    });

    it('offers a heart beside each version, filled for the ones already wanted', async () => {
        renderPage();

        expect(await screen.findAllByRole('button', { name: 'wantlist.add' })).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'wantlist.remove' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'wantlist.onDiscogsWantlist' })).toBeDisabled();
    });

    it('adds a version to the wantlist without opening the add-to-collection dialog', async () => {
        vi.mocked(addToWantlist).mockResolvedValue({ _id: 'w101', origin: 'musivault' });
        renderPage();

        fireEvent.click(await screen.findByRole('button', { name: 'wantlist.add' }));

        await waitFor(() => expect(addToWantlist).toHaveBeenCalledWith(101));
        expect(await screen.findAllByRole('button', { name: 'wantlist.remove' })).toHaveLength(2);
        expect(addToCollection).not.toHaveBeenCalled();
    });

    it('removes a want kept only in Musivault', async () => {
        vi.mocked(removeFromWantlist).mockResolvedValue(undefined);
        renderPage();

        fireEvent.click(await screen.findByRole('button', { name: 'wantlist.remove' }));

        await waitFor(() => expect(removeFromWantlist).toHaveBeenCalledWith('w102'));
        expect(await screen.findAllByRole('button', { name: 'wantlist.add' })).toHaveLength(2);
    });

    it('shows no hearts when rematching a collection item', async () => {
        renderPage('/app/master/1?rematchItemId=abc');

        await screen.findAllByTitle('album.rematch');
        expect(screen.queryByRole('button', { name: 'wantlist.add' })).not.toBeInTheDocument();
    });
});

describe('MasterPage, release details', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: {}, countryCounts: {},
            versions: [version(101), version(102)]
        });
        vi.mocked(getRelease).mockImplementation(async id => release(Number(id)));
        vi.mocked(getWantlist).mockRejectedValue(new Error('offline'));
    });

    it('opens the release page from a version, where it is checked before it is added', async () => {
        renderPage();

        const links = await screen.findAllByTitle('versions.viewRelease');
        expect(links.map(link => link.getAttribute('href'))).toEqual(['/app/release/101', '/app/release/102']);
        expect(addToCollection).not.toHaveBeenCalled();
    });

    it('offers no way to add to the collection from the versions list', async () => {
        renderPage();

        await screen.findAllByTitle('versions.viewRelease');
        fireEvent.click(screen.getAllByTitle('versions.viewRelease')[0]);
        expect(addToCollection).not.toHaveBeenCalled();
    });

    it('rematches a collection item right here, with plain buttons instead of links', async () => {
        vi.mocked(rematchAlbum).mockResolvedValue(undefined as never);
        renderPage('/app/master/1?rematchItemId=abc');

        const buttons = await screen.findAllByTitle('album.rematch');
        expect(screen.queryByTitle('versions.viewRelease')).not.toBeInTheDocument();
        fireEvent.click(buttons[0]);

        await waitFor(() => expect(rematchAlbum).toHaveBeenCalledWith('abc', expect.objectContaining({ newDiscogsId: 101 })));
    });
});
