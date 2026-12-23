import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import SearchBar from './SearchBar';
import { searchByBarcode } from '../../api/discogs';
import { toastService } from '../../utils/toast';

// One stable object, as the real hook gives: SearchBar's effects depend on `t`.
vi.mock('react-i18next', () => {
    const translation = { t: (key: string) => key, i18n: { language: 'en' } };
    return { useTranslation: () => translation };
});
vi.mock('../../api/discogs', () => ({ searchAll: vi.fn(), searchByBarcode: vi.fn(), lookup: vi.fn() }));
vi.mock('../../hooks/collection/useCollectionData', () => ({ useCollectionData: () => ({ refreshCollection: vi.fn(), collection: [], isLoading: false }) }));
vi.mock('../../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../Modal/BarcodeScannerModal', () => ({
    default: ({ onScanSuccess }: { onScanSuccess: (code: string) => void }) => (
        <button onClick={() => onScanSuccess('075678652295')}>scan</button>
    )
}));

const LocationDisplay = () => {
    const loc = useLocation();
    return <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>;
};

const renderSearch = () => render(
    <MemoryRouter initialEntries={['/app']}>
        <Routes>
            <Route path="/app" element={<SearchBar />} />
            <Route path="/app/release/:releaseId" element={<LocationDisplay />} />
            <Route path="/app/master/:masterId" element={<LocationDisplay />} />
        </Routes>
    </MemoryRouter>
);

describe('SearchBar barcode routing', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    });

    it('opens ReleasePage directly when a barcode matches a single pressing', async () => {
        vi.mocked(searchByBarcode).mockResolvedValue([
            { id: 123, title: 'Death - Symbolic', type: 'release', master_id: 99, thumb: '' }
        ] as never);
        renderSearch();

        fireEvent.click(screen.getByText('scan'));

        expect(await screen.findByTestId('location')).toHaveTextContent('/app/release/123');
    });

    it('opens MasterPage pre-filtered to matching releases when all hits share one master', async () => {
        vi.mocked(searchByBarcode).mockResolvedValue([
            { id: 101, title: 'Death - Symbolic', type: 'release', master_id: 99, thumb: '' },
            { id: 102, title: 'Death - Symbolic', type: 'release', master_id: 99, thumb: '' },
        ] as never);
        renderSearch();

        fireEvent.click(screen.getByText('scan'));

        expect(await screen.findByTestId('location')).toHaveTextContent('/app/master/99?barcode=075678652295&releases=101%2C102');
    });

    it('shows the main search result list when barcode hits do not share a single master', async () => {
        vi.mocked(searchByBarcode).mockResolvedValue([
            { id: 201, title: 'Artist A - Album One', type: 'release', master_id: 10, country: 'US', label: 'Label A', catno: 'CAT-1', thumb: '' },
            { id: 202, title: 'Artist B - Album Two', type: 'release', master_id: 20, country: 'UK', label: 'Label B', catno: 'CAT-2', thumb: '' },
        ] as never);
        renderSearch();

        fireEvent.click(screen.getByText('scan'));

        expect(await screen.findByText('Album One')).toBeInTheDocument();
        expect(screen.getByText('Album Two')).toBeInTheDocument();
        expect(screen.getByText('US')).toBeInTheDocument();
        expect(screen.getByText('Label A · CAT-1')).toBeInTheDocument();
    });

    it('shows an error toast when a scanned barcode has no results', async () => {
        vi.mocked(searchByBarcode).mockResolvedValue([]);
        renderSearch();

        fireEvent.click(screen.getByText('scan'));

        await waitFor(() => expect(toastService.error).toHaveBeenCalledWith('search.noBarcodeResults'));
    });
});
