import React from 'react';
import { Check } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { CollectionItem } from '../../types/collection.types';

interface Props {
    /** What the collection holds, e.g. "In your collection". */
    message: string;
    copies: CollectionItem[];
    /** The copies were matched by artist and title, not by Discogs release: say it is a guess. */
    isGuess?: boolean;
}

/** One copy as a short label: its format and descriptions, then its year. */
const describeCopy = (copy: CollectionItem): string =>
    [[copy.format.name, ...(copy.format.descriptions ?? [])].join(' '), copy.album.year].filter(Boolean).join(' · ');

/** Says the user already has a record and links to each copy in the collection. Renders nothing without copies. */
const OwnedCopiesNotice: React.FC<Props> = ({ message, copies, isGuess = false }) => {
    const { t } = useTranslation();

    if (copies.length === 0) return null;

    return (
        <div role="status" className="alert alert-success alert-soft mb-4 text-sm items-start" data-testid="owned-notice">
            <Check size={18} className="mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0">
                <p className="font-medium">{message}</p>
                <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    {copies.map(copy => (
                        <li key={copy._id}>
                            <Link to={`/app/album/${copy._id}`} className="link link-hover">{describeCopy(copy)}</Link>
                        </li>
                    ))}
                </ul>
                {isGuess && <p className="mt-1 text-xs opacity-70">{t('ownership.guessHint', 'Matched by artist and title, so it is a guess.')}</p>}
            </div>
        </div>
    );
};

export default OwnedCopiesNotice;
