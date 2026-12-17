import React from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Ownership } from '../../utils/ownership';

/** A small badge for what the collection holds of a record, see `Ownership`. The guesses say so on hover. */
const OwnedBadge: React.FC<{ ownership: Ownership }> = ({ ownership }) => {
    const { t } = useTranslation();

    if (ownership.kind === 'owned') {
        return (
            <span className="badge badge-xs sm:badge-sm badge-success gap-1" data-testid="owned-badge">
                <Check size={12} aria-hidden="true" />
                {t('wantlist.inCollection', 'In your collection')}
            </span>
        );
    }

    return (
        <span
            className="badge badge-xs sm:badge-sm badge-outline badge-success"
            data-testid="owned-badge"
            title={t('ownership.guessHint', 'Matched by artist and title, so it is a guess.')}
        >
            {ownership.kind === 'other'
                ? t('wantlist.otherPressing', { count: ownership.count, defaultValue: 'You own another pressing' })
                : t('ownership.youOwn', { count: ownership.count, defaultValue: 'You own this album' })}
        </span>
    );
};

export default OwnedBadge;
