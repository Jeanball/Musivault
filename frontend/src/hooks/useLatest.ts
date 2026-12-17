import { useEffect, useRef } from 'react';

/**
 * A ref that always holds the latest `value`.
 *
 * For an effect that must run only when its real inputs change (once on mount, say) but calls
 * something that changes identity more often, such as the translation function `t`, which is
 * new after every language switch. Read it as `ref.current` inside the effect and leave it out of
 * the dependency list: the effect then neither re-runs nor uses a stale value.
 */
export function useLatest<T>(value: T) {
    const ref = useRef(value);
    useEffect(() => {
        ref.current = value;
    });
    return ref;
}
