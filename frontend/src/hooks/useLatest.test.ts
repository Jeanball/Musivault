import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLatest } from './useLatest';

describe('useLatest', () => {
    it('keeps the same ref and follows the latest value', () => {
        const { result, rerender } = renderHook(({ value }) => useLatest(value), { initialProps: { value: 'one' } });
        const first = result.current;
        expect(first.current).toBe('one');

        rerender({ value: 'two' });

        expect(result.current).toBe(first);
        expect(first.current).toBe('two');
    });
});
