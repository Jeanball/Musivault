import React from 'react';
import { Heart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { WantStatus } from '../../types/wantlist.types';

interface Props {
    /** The release's want, `null` when it isn't on the wantlist. */
    status: WantStatus | null;
    isBusy: boolean;
    onAdd: () => void;
    onRemove: () => void;
}

/**
 * A heart beside a release in a list: outlined to add it to the wantlist, filled when it is there. A want kept
 * only in Musivault is removed by clicking the filled heart; one copied from Discogs can't be (it would come
 * back with the next check), so its heart is disabled.
 */
const WantlistToggle: React.FC<Props> = ({ status, isBusy, onAdd, onRemove }) => {
    const { t } = useTranslation();
    const label = status === null ? t('wantlist.add', 'Add to wantlist')
        : status.origin === 'discogs' ? t('wantlist.onDiscogsWantlist', 'On your Discogs wantlist')
            : t('wantlist.remove', 'Remove');

    return (
        <button
            type="button"
            className="btn btn-outline btn-sm btn-square h-auto self-stretch shrink-0"
            onClick={status === null ? onAdd : onRemove}
            disabled={isBusy || status?.origin === 'discogs'}
            aria-label={label}
            title={label}
        >
            <Heart size={16} className={status === null ? '' : 'fill-current text-primary'} aria-hidden="true" />
        </button>
    );
};

export default WantlistToggle;
