import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import WantlistToggle from './WantlistToggle';
import type { WantStatus } from '../../types/wantlist.types';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));

const renderToggle = (status: WantStatus | null, isBusy = false) => {
    const onAdd = vi.fn();
    const onRemove = vi.fn();
    render(<WantlistToggle status={status} isBusy={isBusy} onAdd={onAdd} onRemove={onRemove} />);
    return { onAdd, onRemove };
};

describe('WantlistToggle', () => {
    it('adds a release that is not wanted', () => {
        const { onAdd, onRemove } = renderToggle(null);

        const button = screen.getByRole('button', { name: 'wantlist.add' });
        fireEvent.click(button);

        expect(onAdd).toHaveBeenCalledOnce();
        expect(onRemove).not.toHaveBeenCalled();
    });

    it('removes a want kept only in Musivault', () => {
        const { onAdd, onRemove } = renderToggle({ _id: 'w1', origin: 'musivault' });

        const button = screen.getByRole('button', { name: 'wantlist.remove' });
        fireEvent.click(button);

        expect(onRemove).toHaveBeenCalledOnce();
        expect(onAdd).not.toHaveBeenCalled();
    });

    it('is disabled for a want copied from Discogs: it would come back with the next check', () => {
        renderToggle({ _id: 'w2', origin: 'discogs' });

        expect(screen.getByRole('button', { name: 'wantlist.onDiscogsWantlist' })).toBeDisabled();
    });

    it('is disabled while a request runs', () => {
        renderToggle(null, true);

        expect(screen.getByRole('button', { name: 'wantlist.add' })).toBeDisabled();
    });
});
