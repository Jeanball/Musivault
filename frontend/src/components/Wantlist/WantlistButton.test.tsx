import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import WantlistButton from './WantlistButton';
import { addToWantlist, getWantStatus, removeFromWantlist } from '../../api/wantlist';
import { toastService } from '../../utils/toast';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../api/wantlist', () => ({ getWantStatus: vi.fn(), addToWantlist: vi.fn(), removeFromWantlist: vi.fn() }));
vi.mock('../../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn() } }));

describe('WantlistButton', () => {
    beforeEach(() => vi.clearAllMocks());

    it('offers to add a release that is not wanted, and shows the result', async () => {
        vi.mocked(getWantStatus).mockResolvedValue(null);
        vi.mocked(addToWantlist).mockResolvedValue({ _id: 'w1', origin: 'musivault' });
        render(<WantlistButton releaseId={123} />);

        fireEvent.click(await screen.findByRole('button', { name: /wantlist.add/ }));

        expect(await screen.findByText('wantlist.onWantlist')).toBeInTheDocument();
        expect(addToWantlist).toHaveBeenCalledWith(123);
        expect(toastService.success).toHaveBeenCalled();
    });

    it('lets the user remove a want kept only in Musivault', async () => {
        vi.mocked(getWantStatus).mockResolvedValue({ _id: 'w1', origin: 'musivault' });
        vi.mocked(removeFromWantlist).mockResolvedValue();
        render(<WantlistButton releaseId={123} />);

        fireEvent.click(await screen.findByRole('button', { name: 'wantlist.remove' }));

        expect(await screen.findByRole('button', { name: /wantlist.add/ })).toBeInTheDocument();
        expect(removeFromWantlist).toHaveBeenCalledWith('w1');
    });

    it('shows a want copied from Discogs as done, with no remove button', async () => {
        vi.mocked(getWantStatus).mockResolvedValue({ _id: 'w2', origin: 'discogs' });
        render(<WantlistButton releaseId={123} />);

        expect(await screen.findByTestId('on-discogs-wantlist')).toHaveTextContent('wantlist.onDiscogsWantlist');
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('renders nothing while the status loads, and when the lookup fails', async () => {
        vi.mocked(getWantStatus).mockRejectedValue(new Error('offline'));
        const { container } = render(<WantlistButton releaseId={123} />);

        await waitFor(() => expect(getWantStatus).toHaveBeenCalled());
        expect(container).toBeEmptyDOMElement();
    });

    it('reports a failed add and stays on "Add"', async () => {
        vi.mocked(getWantStatus).mockResolvedValue(null);
        vi.mocked(addToWantlist).mockRejectedValue(new Error('x'));
        render(<WantlistButton releaseId={123} />);

        fireEvent.click(await screen.findByRole('button', { name: /wantlist.add/ }));

        await waitFor(() => expect(toastService.error).toHaveBeenCalledWith('wantlist.addFailed'));
        expect(screen.getByRole('button', { name: /wantlist.add/ })).toBeInTheDocument();
    });
});
