import { useMemo } from 'react';
import { useCollectionData } from './collection/useCollectionData';
import { buildOwnedIndex } from '../utils/ownership';

/**
 * The user's collection as an index to ask "do I own this release / this album?" from a page that lists records
 * found on Discogs. `isReady` is false while the collection loads, so a page shows no badges rather than wrong ones.
 */
export function useOwnership() {
    const { collection, isLoading } = useCollectionData();
    const index = useMemo(() => buildOwnedIndex(collection), [collection]);
    return { index, isReady: !isLoading };
}
