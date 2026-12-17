import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useWantRemovalOffer } from './useWantRemovalOffer';
import { getWantStatus, removeFromWantlist } from '../api/wantlist';
import { toastService } from '../utils/toast';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../api/wantlist', () => ({ getWantStatus: vi.fn(), removeFromWantlist: vi.fn() }));
vi.mock('../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const done = vi.fn();
const Harness = () => {
    const { offerWantRemoval, removeWantModal } = useWantRemovalOffer();
    return (
        <>
            <button onClick={() => offerWantRemoval(123, 'Symbolic').then(done)}>add</button>
            {removeWantModal}
        </>
    );
};

const add = async () => {
    render(<Harness />);
    await act(async () => { fireEvent.click(screen.getByText('add')); });
};

describe('useWantRemovalOffer', () => {
    beforeEach(() => vi.clearAllMocks());

    it('removes a Musivault want when the user says so, and only then settles', async () => {
        vi.mocked(getWantStatus).mockResolvedValue({ _id: 'w1', origin: 'musivault' });
        vi.mocked(removeFromWantlist).mockResolvedValue();
        await add();
        expect(done).not.toHaveBeenCalled();

        await act(async () => { fireEvent.click(screen.getByText('wantlist.remove')); });

        expect(removeFromWantlist).toHaveBeenCalledWith('w1');
        expect(toastService.success).toHaveBeenCalled();
        expect(done).toHaveBeenCalled();
        expect(screen.queryByText('wantlist.removeOfferTitle')).not.toBeInTheDocument();
    });

    it.each(['wantlist.keepWant', 'common.close'])('keeps the want on %s', async button => {
        vi.mocked(getWantStatus).mockResolvedValue({ _id: 'w1', origin: 'musivault' });
        await add();

        await act(async () => { fireEvent.click(screen.getByText(button)); });

        expect(removeFromWantlist).not.toHaveBeenCalled();
        expect(done).toHaveBeenCalled();
    });

    it('says to remove a Discogs want on Discogs, without asking', async () => {
        vi.mocked(getWantStatus).mockResolvedValue({ _id: 'w2', origin: 'discogs' });
        await add();

        expect(toastService.info).toHaveBeenCalledWith('wantlist.stillOnDiscogs');
        expect(screen.queryByText('wantlist.removeOfferTitle')).not.toBeInTheDocument();
        expect(done).toHaveBeenCalled();
    });

    it.each([
        ['the release is not wanted', () => Promise.resolve(null)],
        ['the lookup fails', () => Promise.reject(new Error('down'))]
    ])('asks nothing when %s', async (_, status) => {
        vi.mocked(getWantStatus).mockImplementation(status);
        await add();

        expect(screen.queryByText('wantlist.removeOfferTitle')).not.toBeInTheDocument();
        expect(toastService.info).not.toHaveBeenCalled();
        expect(done).toHaveBeenCalled();
    });

    it('reports a failed removal and still settles', async () => {
        vi.mocked(getWantStatus).mockResolvedValue({ _id: 'w1', origin: 'musivault' });
        vi.mocked(removeFromWantlist).mockRejectedValue(new Error('down'));
        await add();

        await act(async () => { fireEvent.click(screen.getByText('wantlist.remove')); });

        expect(toastService.error).toHaveBeenCalledWith('wantlist.removeFailed');
        expect(done).toHaveBeenCalled();
    });
});
