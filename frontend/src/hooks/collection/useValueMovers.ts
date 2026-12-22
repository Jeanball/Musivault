import { useCallback, useEffect, useState } from 'react';
import { getValueMovers } from '../../api/collection';
import type { ValueChangePeriod, ValueMoversResponse } from '../../api/collection';

interface UseValueMovers {
    period: ValueChangePeriod;
    setPeriod: (period: ValueChangePeriod) => void;
    data: ValueMoversResponse | null;
    isLoading: boolean;
    reload: () => Promise<void>;
}

export const useValueMovers = (initialPeriod: ValueChangePeriod = 'all'): UseValueMovers => {
    const [period, setPeriod] = useState<ValueChangePeriod>(initialPeriod);
    const [data, setData] = useState<ValueMoversResponse | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(true);

    const load = useCallback(async (targetPeriod: ValueChangePeriod) => {
        try {
            return await getValueMovers(targetPeriod);
        } catch (error) {
            console.error('Failed to load album value movers:', error);
            return null;
        }
    }, []);

    useEffect(() => {
        let active = true;
        setIsLoading(true);
        load(period).then((res) => {
            if (!active) return;
            if (res) setData(res);
            setIsLoading(false);
        });
        return () => { active = false; };
    }, [load, period]);

    const reload = useCallback(async () => {
        const res = await load(period);
        if (res) setData(res);
    }, [load, period]);

    return { period, setPeriod, data, isLoading, reload };
};
