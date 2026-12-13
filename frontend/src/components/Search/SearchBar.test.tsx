import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import SearchBar from './SearchBar';
import { getRelease, searchByBarcode } from '../../api/discogs';
import { addToCollection } from '../../api/collection';
import { getWantStatus, removeFromWantlist } from '../../api/wantlist';

// One stable object, as the real hook gives: SearchBar's effects depend on `t`.
vi.mock('react-i18next', () => {
    const translation = { t: (key: string) => key, i18n: { language: 'en' } };
    return { useTranslation: () => translation };
});
vi.mock('../../api/discogs', () => ({ getRelease: vi.fn(), searchByBarcode: vi.fn(), search: vi.fn() }));
vi.mock('../../api/collection', () => ({ addToCollection: vi.fn() }));
vi.mock('../../api/wantlist', () => ({ getWantStatus: vi.fn(), removeFromWantlist: vi.fn() }));
vi.mock('../../hooks/collection/useCollectionData', () => ({ useCollectionData: () => ({ refreshCollection: vi.fn(), collection: [], isLoading: false }) }));
vi.mock('../../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../Modal/BarcodeScannerModal', () => ({
    default: ({ onScanSuccess }: { onScanSuccess: (code: string) => void }) => <button onClick={() => onScanSuccess('123')}>scan</button>
}));

describe('SearchBar barcode add', () => {
    it('asks about a wanted release after adding it from a scan', async () => {
        window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
        vi.mocked(searchByBarcode).mockResolvedValue([{ id: 123 }] as never);
        vi.mocked(getRelease).mockResolvedValue({ discogsId: 123, title: 'Symbolic', availableFormats: [] } as never);
        vi.mocked(addToCollection).mockResolvedValue({ item: { _id: 'item-9' } } as never);
        vi.mocked(getWantStatus).mockResolvedValue({ _id: 'w1', origin: 'musivault' });
        vi.mocked(removeFromWantlist).mockResolvedValue();
        render(<MemoryRouter><SearchBar /></MemoryRouter>);

        fireEvent.click(screen.getByText('scan'));
        fireEvent.click(await screen.findByText('wantlist.remove'));

        await waitFor(() => expect(removeFromWantlist).toHaveBeenCalledWith('w1'));
        expect(getWantStatus).toHaveBeenCalledWith(123);
    });
});
