import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useWantStatuses } from './useWantStatuses';
import { addToWantlist, getWantlist, removeFromWantlist } from '../api/wantlist';
import type { Wantlist } from '../types/wantlist.types';

vi.mock('../api/wantlist', () => ({ getWantlist: vi.fn(), addToWantlist: vi.fn(), removeFromWantlist: vi.fn() }));

const wantlist = (wants: { _id: string; releaseId: number; origin: 'discogs' | 'musivault' }[]) =>
    ({ wants, connection: 'unavailable', priceCheck: null }) as unknown as Wantlist;

describe('useWantStatuses', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('reads the wantlist once and answers per release, whatever the Discogs connection', async () => {
        vi.mocked(getWantlist).mockResolvedValue(wantlist([{ _id: 'w1', releaseId: 10, origin: 'discogs' }, { _id: 'w2', releaseId: 20, origin: 'musivault' }]));

        const { result } = renderHook(() => useWantStatuses());
        expect(result.current.isReady).toBe(false);
        await waitFor(() => expect(result.current.isReady).toBe(true));

        expect(result.current.statusOf(10)).toEqual({ _id: 'w1', origin: 'discogs' });
        expect(result.current.statusOf(20)).toEqual({ _id: 'w2', origin: 'musivault' });
        expect(result.current.statusOf(30)).toBeNull();
        expect(getWantlist).toHaveBeenCalledOnce();
    });

    it('adds and removes a want, keeping its state', async () => {
        vi.mocked(getWantlist).mockResolvedValue(wantlist([]));
        vi.mocked(addToWantlist).mockResolvedValue({ _id: 'w9', origin: 'musivault' });
        vi.mocked(removeFromWantlist).mockResolvedValue(undefined);
        const { result } = renderHook(() => useWantStatuses());
        await waitFor(() => expect(result.current.isReady).toBe(true));

        await act(() => result.current.add(99));
        expect(addToWantlist).toHaveBeenCalledWith(99);
        expect(result.current.statusOf(99)).toEqual({ _id: 'w9', origin: 'musivault' });

        await act(() => result.current.remove(99));
        expect(removeFromWantlist).toHaveBeenCalledWith('w9');
        expect(result.current.statusOf(99)).toBeNull();
    });

    it('keeps the state when the server refuses', async () => {
        vi.mocked(getWantlist).mockResolvedValue(wantlist([{ _id: 'w1', releaseId: 10, origin: 'musivault' }]));
        vi.mocked(removeFromWantlist).mockRejectedValue(new Error('409'));
        const { result } = renderHook(() => useWantStatuses());
        await waitFor(() => expect(result.current.isReady).toBe(true));

        await expect(act(() => result.current.remove(10))).rejects.toThrow('409');
        expect(result.current.statusOf(10)).toEqual({ _id: 'w1', origin: 'musivault' });
    });
});
