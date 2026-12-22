import { useCallback, useEffect, useState } from 'react';
import { getItemPriceHistory } from '../../api/collection';
import type { ItemPriceHistoryResponse } from '../../api/collection';

interface UseItemPriceHistory {
    history: ItemPriceHistoryResponse | null;
    isLoading: boolean;
    reload: () => Promise<void>;
}

export const useItemPriceHistory = (
    itemId?: string,
    enabled: boolean = true
): UseItemPriceHistory => {
    const [history, setHistory] = useState<ItemPriceHistoryResponse | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(false);

    const load = useCallback(async (id: string) => {
        try {
            return await getItemPriceHistory(id);
        } catch (error) {
            console.error('Failed to load item price history:', error);
            return null;
        }
    }, []);

    useEffect(() => {
        if (!itemId || !enabled) {
            setHistory(null);
            setIsLoading(false);
            return;
        }

        let active = true;
        setIsLoading(true);
        load(itemId).then((res) => {
            if (!active) return;
            setHistory(res);
            setIsLoading(false);
        });
        return () => { active = false; };
    }, [itemId, enabled, load]);

    const reload = useCallback(async () => {
        if (!itemId || !enabled) return;
        const res = await load(itemId);
        if (res) setHistory(res);
    }, [itemId, enabled, load]);

    return { history, isLoading, reload };
};
