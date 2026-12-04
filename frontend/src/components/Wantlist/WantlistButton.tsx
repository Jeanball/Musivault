import React, { useCallback, useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { addToWantlist, getWantStatus, removeFromWantlist } from '../../api/wantlist';
import { isCanceledError } from '../../api/errors';
import { toastService } from '../../utils/toast';
import type { WantStatus } from '../../types/wantlist.types';

interface Props {
    releaseId: number | string;
}

/**
 * Adds a release to the wantlist, or shows that it is on it. A want kept only in Musivault can be removed
 * here; one copied from Discogs can't (it would come back with the next update), so it is shown as done.
 */
const WantlistButton: React.FC<Props> = ({ releaseId }) => {
    const { t } = useTranslation();
    const [status, setStatus] = useState<WantStatus | null | undefined>(undefined);
    const [isBusy, setIsBusy] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        setStatus(undefined);
        getWantStatus(releaseId, controller.signal)
            .then(setStatus)
            // A failed lookup only hides the button: the page works without it.
            .catch(error => { if (!isCanceledError(error)) setStatus(undefined); });
        return () => controller.abort();
    }, [releaseId]);

    const add = useCallback(async () => {
        setIsBusy(true);
        try {
            setStatus(await addToWantlist(releaseId));
            toastService.success(t('wantlist.added', 'Added to your wantlist.'));
        } catch {
            toastService.error(t('wantlist.addFailed', 'Could not add it to your wantlist.'));
        } finally {
            setIsBusy(false);
        }
    }, [releaseId, t]);

    const remove = useCallback(async (wantId: string) => {
        setIsBusy(true);
        try {
            await removeFromWantlist(wantId);
            setStatus(null);
            toastService.success(t('wantlist.removed', 'Removed from your wantlist.'));
        } catch {
            toastService.error(t('wantlist.removeFailed', 'Could not remove it from your wantlist.'));
        } finally {
            setIsBusy(false);
        }
    }, [t]);

    if (status === undefined) return null;

    if (status === null) {
        return (
            <button className="btn btn-outline btn-sm gap-2" onClick={add} disabled={isBusy}>
                <Heart size={16} aria-hidden="true" />
                {t('wantlist.add', 'Add to wantlist')}
            </button>
        );
    }

    if (status.origin === 'discogs') {
        return (
            <span className="inline-flex items-center gap-2 text-sm text-base-content/70" data-testid="on-discogs-wantlist">
                <Heart size={16} className="fill-current text-primary" aria-hidden="true" />
                {t('wantlist.onDiscogsWantlist', 'On your Discogs wantlist')}
            </span>
        );
    }

    return (
        <span className="inline-flex items-center gap-3 text-sm">
            <span className="inline-flex items-center gap-2 text-base-content/70">
                <Heart size={16} className="fill-current text-primary" aria-hidden="true" />
                {t('wantlist.onWantlist', 'On your wantlist')}
            </span>
            <button className="btn btn-ghost btn-xs" onClick={() => remove(status._id)} disabled={isBusy}>
                {t('wantlist.remove', 'Remove')}
            </button>
        </span>
    );
};

export default WantlistButton;
