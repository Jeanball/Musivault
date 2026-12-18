import { createContext, useContext } from 'react';
import type { CollectionItem } from '../types/collection.types';

/** The collection context and its hook, apart from the provider so the provider file exports only a component (Fast Refresh). */

export interface RefreshOptions {
    /** Refetch in place, without the loading state, so the list, scroll and filters stay put */
    silent?: boolean;
}

export interface CollectionContextType {
    collection: CollectionItem[];
    isLoading: boolean;
    isDeleting: boolean;
    refreshCollection: (options?: RefreshOptions) => Promise<void>;
    handleDeleteItem: (itemId: string) => Promise<void>;
}

export const CollectionContext = createContext<CollectionContextType | undefined>(undefined);

export const useCollectionContext = () => {
    const context = useContext(CollectionContext);
    if (context === undefined) {
        throw new Error('useCollectionContext must be used within a CollectionProvider');
    }
    return context;
};
