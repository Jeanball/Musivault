import React from 'react';
import { Link } from 'react-router';
import { ExternalLink, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { WantItem } from '../../types/wantlist.types';
import { getImageUrl } from '../../utils/imageUrl';
import { formatPrice, ownedConditions, sellMasterUrl, sellReleaseUrl } from '../../utils/wantlist';

interface Props {
    want: WantItem;
    /** Remove a want kept only in Musivault. Wants copied from Discogs have no remove button. */
    onRemove?: (want: WantItem) => void;
}

/** One wanted release: cover, details, and links to its copies for sale on Discogs. */
const WantCard: React.FC<Props> = ({ want, onRemove }) => {
    const { t } = useTranslation();
    const details = [want.year, want.format, want.label].filter(Boolean).join(' · ');
    const descriptions = want.formatDescriptions.join(', ');

    return (
        <div className="card card-side bg-base-100 shadow-panel" data-testid="want-card">
            <figure className="w-28 shrink-0 bg-base-200">
                <img src={getImageUrl(want.thumb || want.cover)} alt="" loading="lazy" className="h-full w-full object-cover" />
            </figure>
            <div className="card-body min-w-0 gap-1 p-3">
                {want.origin === 'musivault' && (
                    <div className="flex items-center gap-1">
                        <span className="badge badge-ghost badge-sm">{t('wantlist.musivaultOnly', 'Musivault only')}</span>
                        {onRemove && (
                            <button
                                className="btn btn-ghost btn-xs btn-circle ml-auto"
                                onClick={() => onRemove(want)}
                                aria-label={t('wantlist.removeFromList', 'Remove from wantlist')}
                            >
                                <X size={14} aria-hidden="true" />
                            </button>
                        )}
                    </div>
                )}
                {(want.owned || want.otherPressings) && (
                    <div className="flex flex-wrap items-center gap-1" data-testid="want-ownership">
                        {want.owned ? (
                            <Link to={`/app/album/${want.owned.itemId}`} className="badge badge-success badge-sm" title={t('wantlist.conditionHint', 'Media / sleeve')}>
                                {[t('wantlist.inCollection', 'In your collection'), ...ownedConditions(want)].join(' · ')}
                            </Link>
                        ) : (
                            <span className="badge badge-info badge-soft badge-sm" title={t('wantlist.otherPressingHint', 'Same artist and title, a different release. A guess.')}>
                                {t('wantlist.otherPressing', { count: want.otherPressings, defaultValue: 'You own another pressing' })}
                            </span>
                        )}
                    </div>
                )}
                <Link to={`/app/release/${want.releaseId}`} className="min-w-0 hover:text-primary">
                    <h3 className="truncate font-semibold">{want.title}</h3>
                    <p className="truncate text-sm text-base-content/70">{want.artist}</p>
                </Link>
                {details && <p className="truncate text-xs text-base-content/60">{details}</p>}
                {descriptions && <p className="truncate text-xs text-base-content/60">{descriptions}</p>}
                {want.market && (
                    <p
                        className={`text-sm font-medium ${want.market.forSale > 0 ? 'text-success' : 'text-base-content/50'}`}
                        title={new Date(want.market.checkedAt).toLocaleString()}
                        data-testid="want-market"
                    >
                        {want.market.forSale === 0
                            ? t('wantlist.noneForSale', 'None for sale')
                            : [
                                t('wantlist.forSale', { count: want.market.forSale, defaultValue: '{{count}} for sale' }),
                                want.market.lowest !== undefined
                                    ? t('wantlist.fromPrice', { price: formatPrice(want.market.lowest, want.market.currency), defaultValue: 'from {{price}}' })
                                    : null
                            ].filter(Boolean).join(' · ')}
                    </p>
                )}
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <a href={sellReleaseUrl(want.releaseId)} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-xs">
                        {t('wantlist.copiesForSale', 'Copies for sale')}
                        <ExternalLink size={12} aria-hidden="true" />
                    </a>
                    {want.masterId && (
                        <a href={sellMasterUrl(want.masterId)} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-xs">
                            {t('wantlist.allPressings', 'All pressings')}
                            <ExternalLink size={12} aria-hidden="true" />
                        </a>
                    )}
                </div>
            </div>
        </div>
    );
};

export default WantCard;
