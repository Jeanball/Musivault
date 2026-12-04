import React from 'react';
import { NavLink } from 'react-router';
import { useTranslation } from 'react-i18next';

/**
 * Collection / Wantlist tabs for phones, where the bottom bar has no room for a Wantlist entry. From `lg`
 * up the top menu has its own Wantlist item, so this is hidden there.
 */
const CollectionWantlistSwitch: React.FC = () => {
    const { t } = useTranslation();
    const tab = ({ isActive }: { isActive: boolean }) => `tab ${isActive ? 'tab-active font-semibold' : ''}`;

    return (
        <div role="tablist" className="tabs tabs-box mb-4 w-full lg:hidden" data-testid="collection-wantlist-switch">
            <NavLink to="/app/collection" role="tab" className={tab} end>{t('nav.collection', 'Collection')}</NavLink>
            <NavLink to="/app/wantlist" role="tab" className={tab} end>{t('nav.wantlist', 'Wantlist')}</NavLink>
        </div>
    );
};

export default CollectionWantlistSwitch;
