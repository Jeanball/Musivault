import { useCallback, useEffect, useState } from 'react';
import { addToWantlist, getWantlist, removeFromWantlist } from '../api/wantlist';
import { isCanceledError } from '../api/errors';
import type { WantStatus } from '../types/wantlist.types';

/**
 * Which releases are on the user's wantlist, read once, for a page that lists many releases (one request,
 * not one per row). `statusOf` is `null` for a release that isn't wanted, and also while loading or when the
 * list could not be read, so the page keeps working without it. `add` and `remove` change the wantlist and this
 * state, and reject when the server does.
 */
export function useWantStatuses() {
    const [statuses, setStatuses] = useState<Map<number, WantStatus>>(new Map());
    const [isReady, setIsReady] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        getWantlist(controller.signal)
            .then(({ wants }) => {
                setStatuses(new Map(wants.map(want => [want.releaseId, { _id: want._id, origin: want.origin }])));
                setIsReady(true);
            })
            // Without the list the hearts stay hidden; adding to the collection is unaffected.
            .catch(error => { if (!isCanceledError(error)) setStatuses(new Map()); });
        return () => controller.abort();
    }, []);

    const statusOf = useCallback((releaseId: number) => statuses.get(releaseId) ?? null, [statuses]);

    const add = useCallback(async (releaseId: number) => {
        const status = await addToWantlist(releaseId);
        setStatuses(current => new Map(current).set(releaseId, status));
    }, []);

    const remove = useCallback(async (releaseId: number) => {
        const status = statuses.get(releaseId);
        if (!status) return;
        await removeFromWantlist(status._id);
        setStatuses(current => {
            const next = new Map(current);
            next.delete(releaseId);
            return next;
        });
    }, [statuses]);

    return { isReady, statusOf, add, remove };
}
