import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import MasterPage from './MasterPage';
import { getMasterVersions, getRelease } from '../api/discogs';
import { addToCollection, rematchAlbum } from '../api/collection';
import { addToWantlist, getWantlist, removeFromWantlist } from '../api/wantlist';
import { useCollectionData } from '../hooks/collection/useCollectionData';
import type { AlbumDetails } from '../types/album.types';
import type { CollectionItem } from '../types/collection.types';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));
vi.mock('../api/discogs', () => ({ getMasterVersions: vi.fn(), getRelease: vi.fn() }));
vi.mock('../api/collection', () => ({ addToCollection: vi.fn(), rematchAlbum: vi.fn() }));
vi.mock('../api/wantlist', () => ({ getWantlist: vi.fn(), addToWantlist: vi.fn(), removeFromWantlist: vi.fn() }));
vi.mock('../hooks/collection/useCollectionData', () => ({ useCollectionData: vi.fn() }));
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
        vi.mocked(useCollectionData).mockReturnValue({ collection: [], isLoading: false } as never);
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
        vi.mocked(useCollectionData).mockReturnValue({ collection: [], isLoading: false } as never);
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

describe('MasterPage, already in the collection', () => {
    const copy = (id: string, discogsId: number | undefined, title = 'World Painted Blood'): CollectionItem => ({
        _id: id, album: { _id: `a${id}`, title, artist: 'Slayer', cover_image: '', thumb: '', year: '2009', discogsId },
        format: { name: 'Vinyl', descriptions: [`LP ${discogsId}`], text: '' }, addedAt: '2026-01-01'
    });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: {}, countryCounts: {},
            versions: [version(101), version(102)]
        });
        vi.mocked(getRelease).mockImplementation(async id => release(Number(id)));
        vi.mocked(getWantlist).mockRejectedValue(new Error('offline'));
    });

    it('marks the version that is in the collection, and links to the copy at the top', async () => {
        vi.mocked(useCollectionData).mockReturnValue({ collection: [copy('c1', 102)], isLoading: false } as never);
        renderPage();

        const notice = await screen.findByTestId('owned-notice');
        expect(notice).toHaveTextContent('ownership.albumInCollection');
        expect(notice.querySelector('a')).toHaveAttribute('href', '/app/album/c1');
        // Only release 102 is the owned one.
        const badges = await screen.findAllByTestId('owned-badge');
        expect(badges).toHaveLength(1);
        expect(badges[0].closest('a')).toHaveAttribute('href', '/app/release/102');
    });

    it('still finds the album when another pressing of it is the one owned', async () => {
        vi.mocked(useCollectionData).mockReturnValue({ collection: [copy('c9', 555)], isLoading: false } as never);
        renderPage();

        expect(await screen.findByTestId('owned-notice')).toBeInTheDocument();
        await screen.findAllByTitle('versions.viewRelease');
        expect(screen.queryByTestId('owned-badge')).not.toBeInTheDocument();
    });

    it('says nothing when the album is not in the collection, or while rematching', async () => {
        vi.mocked(useCollectionData).mockReturnValue({ collection: [copy('c1', 102, 'Other Album')], isLoading: false } as never);
        const { unmount } = renderPage();
        await screen.findAllByTitle('versions.viewRelease');
        expect(screen.queryByTestId('owned-notice')).not.toBeInTheDocument();
        unmount();

        vi.mocked(useCollectionData).mockReturnValue({ collection: [copy('c1', 102)], isLoading: false } as never);
        renderPage('/app/master/1?rematchItemId=c1');
        await screen.findAllByTitle('album.rematch');
        expect(screen.queryByTestId('owned-notice')).not.toBeInTheDocument();
        expect(screen.queryByTestId('owned-badge')).not.toBeInTheDocument();
    });
});

describe('MasterPage, pressings that look alike', () => {
    const same = (discogsId: number): AlbumDetails => ({
        discogsId, title: 'World Painted Blood', artist: 'Slayer', year: '2009', thumb: '', cover_image: '',
        availableFormats: [{ name: 'Vinyl', descriptions: ['LP', 'Album'], text: 'Black' }]
    });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: {}, countryCounts: {},
            versions: [{ ...version(101), catno: 'AMER-1' }, { ...version(102), catno: 'AMER-2' }]
        });
        vi.mocked(getRelease).mockImplementation(async id => same(Number(id)));
        vi.mocked(getWantlist).mockRejectedValue(new Error('offline'));
        vi.mocked(useCollectionData).mockReturnValue({ collection: [], isLoading: false } as never);
    });

    it('gives each pressing its own row and release page, told apart by catalogue number', async () => {
        renderPage();

        const rows = await screen.findAllByTitle('versions.viewRelease');
        expect(rows.map(row => row.getAttribute('href'))).toEqual(['/app/release/101', '/app/release/102']);
        expect(rows[0]).toHaveTextContent('AMER-1');
        expect(rows[1]).toHaveTextContent('AMER-2');
    });

    it('marks exactly the pressing that is owned, by its release id', async () => {
        vi.mocked(useCollectionData).mockReturnValue({
            collection: [{
                _id: 'c2', album: { _id: 'a2', title: 'World Painted Blood', artist: 'Slayer', cover_image: '', thumb: '', year: '2009', discogsId: 102 },
                format: { name: 'Vinyl', descriptions: ['LP', 'Album'], text: 'Black' }, addedAt: '2026-01-01'
            }]
        } as never);
        renderPage();

        const badges = await screen.findAllByTestId('owned-badge');
        expect(badges).toHaveLength(1);
        expect(badges[0].closest('a')).toHaveAttribute('href', '/app/release/102');
    });
});

describe('MasterPage, another master of the same title', () => {
    const copyOf = (id: string, descriptions: string[]): CollectionItem => ({
        _id: id, album: { _id: `a${id}`, title: 'World Painted Blood', artist: 'Slayer', cover_image: '', thumb: '', year: '2009', discogsId: Number(id) },
        format: { name: 'Vinyl', descriptions, text: '' }, addedAt: '2026-01-01'
    });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getRelease).mockImplementation(async id => release(Number(id)));
        vi.mocked(getWantlist).mockRejectedValue(new Error('offline'));
        vi.mocked(useCollectionData).mockReturnValue({
            collection: [copyOf('7', ['7"']), copyOf('8', ['7"']), copyOf('9', ['LP', 'Album'])], isLoading: false
        } as never);
    });

    it('lists only the copies that fit the formats of this master', async () => {
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: {}, countryCounts: {},
            versions: [{ ...version(101), format: 'LP, Album' }]
        });
        renderPage();

        const links = (await screen.findByTestId('owned-notice')).querySelectorAll('a');
        expect([...links].map(a => a.getAttribute('href'))).toEqual(['/app/album/9']);
    });

    it('lists the 7" copies on the master that is the 7"', async () => {
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: {}, countryCounts: {},
            versions: [{ ...version(102), format: '7", 33 ⅓ RPM' }]
        });
        renderPage();

        const links = (await screen.findByTestId('owned-notice')).querySelectorAll('a');
        expect([...links].map(a => a.getAttribute('href'))).toEqual(['/app/album/7', '/app/album/8']);
    });

    it('still lists the retail copy when one of the master\'s versions is a promo', async () => {
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: {}, countryCounts: {},
            versions: [{ ...version(101), format: 'LP, Album' }, { ...version(102), format: 'Album, Promo' }]
        });
        renderPage();

        const links = (await screen.findByTestId('owned-notice')).querySelectorAll('a');
        expect([...links].map(a => a.getAttribute('href'))).toEqual(['/app/album/9']);
    });
});

describe('MasterPage, barcode pre-filter', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(useCollectionData).mockReturnValue({ collection: [], isLoading: false } as never);
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: { Vinyl: 3 }, countryCounts: { US: 3 },
            versions: [version(101), version(102), version(103)]
        });
        vi.mocked(getRelease).mockImplementation(async id => release(Number(id)));
        vi.mocked(getWantlist).mockRejectedValue(new Error('offline'));
    });

    it('shows only the versions matching the scanned barcode and lets the user expand to all versions', async () => {
        renderPage('/app/master/1?barcode=075678652295&releases=101,103');

        expect(await screen.findByTestId('barcode-filter-banner')).toBeInTheDocument();
        const filteredLinks = await screen.findAllByTitle('versions.viewRelease');
        expect(filteredLinks.map(link => link.getAttribute('href'))).toEqual(['/app/release/101', '/app/release/103']);

        fireEvent.click(screen.getByRole('button', { name: 'versions.showAllVersions' }));

        await waitFor(() => {
            const allLinks = screen.getAllByTitle('versions.viewRelease');
            expect(allLinks.map(link => link.getAttribute('href'))).toEqual(['/app/release/101', '/app/release/102', '/app/release/103']);
        });

        fireEvent.click(screen.getByRole('button', { name: 'versions.showBarcodeMatchesOnly' }));

        await waitFor(() => {
            const backToFiltered = screen.getAllByTitle('versions.viewRelease');
            expect(backToFiltered.map(link => link.getAttribute('href'))).toEqual(['/app/release/101', '/app/release/103']);
        });
    });

    it('falls back to all versions if none of the barcode release ids exist in the master', async () => {
        renderPage('/app/master/1?barcode=075678652295&releases=999');

        const links = await screen.findAllByTitle('versions.viewRelease');
        expect(links.map(link => link.getAttribute('href'))).toEqual(['/app/release/101', '/app/release/102', '/app/release/103']);
        expect(screen.queryByTestId('barcode-filter-banner')).not.toBeInTheDocument();
    });

    it('hides placeholder "none" catalogue numbers on versions while keeping real ones', async () => {
        vi.mocked(getMasterVersions).mockResolvedValue({
            masterTitle: 'World Painted Blood', masterArtist: 'Slayer', coverImage: '', formatCounts: { Vinyl: 2 }, countryCounts: { US: 2 },
            versions: [
                { ...version(101), catno: 'none' },
                { ...version(102), catno: 'AR-2009' }
            ]
        });

        renderPage('/app/master/1');

        expect(await screen.findByText('AR-2009')).toBeInTheDocument();
        expect(screen.queryByText('none')).not.toBeInTheDocument();
    });
});
