import React, { useState, useEffect, type ReactNode, useCallback } from 'react';
import { getCollection, removeFromCollection } from '../api/collection';
import { useTranslation } from 'react-i18next';
import { toastService } from '../utils/toast';
import type { CollectionItem } from '../types/collection.types';
import { CollectionContext, type RefreshOptions } from './useCollectionContext';


export const CollectionProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const { t } = useTranslation();
    const [collection, setCollection] = useState<CollectionItem[]>([]);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [isDeleting, setIsDeleting] = useState<boolean>(false);

    const fetchCollection = useCallback(async ({ silent = false }: RefreshOptions = {}) => {
        if (!silent) setIsLoading(true);
        try {
            setCollection(await getCollection());
        } catch (error) {
            console.error("Error loading collection: ", error);
            // Optional: Show toast if not a 401 (auth handled by layout)
        } finally {
            if (!silent) setIsLoading(false);
        }
    }, []);

    // Initial fetch
    useEffect(() => {
        fetchCollection();
    }, [fetchCollection]);

    const handleDeleteItem = async (itemId: string) => {
        setIsDeleting(true);
        try {
            await removeFromCollection(itemId);
            setCollection(currentCollection => currentCollection.filter(item => item._id !== itemId));
            toastService.success(t('album.removed'));
        } catch (error) {
            console.log(error);
            toastService.error(t('album.failedRemove'));
        } finally {
            setIsDeleting(false);
        }
    };

    return (
        <CollectionContext.Provider value={{
            collection,
            isLoading,
            isDeleting,
            refreshCollection: fetchCollection,
            handleDeleteItem
        }}>
            {children}
        </CollectionContext.Provider>
    );
};
