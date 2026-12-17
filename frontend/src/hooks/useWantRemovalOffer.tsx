import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getWantStatus, removeFromWantlist } from '../api/wantlist';
import { toastService } from '../utils/toast';
import RemoveWantModal from '../components/Wantlist/RemoveWantModal';

/**
 * After a release is added to the collection, deals with its want. One kept only in Musivault: asks whether
 * to remove it (a better copy may still be wanted). One copied from Discogs: says to remove it there, as the
 * next check would bring it back. Render `removeWantModal`; `offerWantRemoval` settles once the user has
 * answered, at once when there is nothing to ask, and never rejects (the add has already succeeded).
 */
export function useWantRemovalOffer() {
    const { t } = useTranslation();
    const [title, setTitle] = useState<string | null>(null);
    const answerRef = useRef<((remove: boolean) => void) | null>(null);

    const answer = useCallback((remove: boolean) => {
        setTitle(null);
        answerRef.current?.(remove);
        answerRef.current = null;
    }, []);

    const offerWantRemoval = useCallback(async (releaseId: number | string, releaseTitle: string) => {
        // A failed lookup asks nothing: the want stays, and the wantlist shows it as owned.
        const want = await getWantStatus(releaseId).catch(() => null);
        if (!want) return;
        if (want.origin === 'discogs') {
            toastService.info(t('wantlist.stillOnDiscogs', 'It is still on your Discogs wantlist. Remove it on Discogs.'));
            return;
        }
        const remove = await new Promise<boolean>(resolve => {
            answerRef.current = resolve;
            setTitle(releaseTitle);
        });
        if (!remove) return;
        try {
            await removeFromWantlist(want._id);
            toastService.success(t('wantlist.removed', 'Removed from your wantlist.'));
        } catch {
            toastService.error(t('wantlist.removeFailed', 'Could not remove it from your wantlist.'));
        }
    }, [t]);

    const removeWantModal = title === null ? null : <RemoveWantModal title={title} onAnswer={answer} />;

    return { offerWantRemoval, removeWantModal };
}
