import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Bell, User, Settings, Upload, Info, Disc3 } from 'lucide-react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import ProfileSettings from '../components/Settings/ProfileSettings';
import PreferencesSettings from '../components/Settings/PreferencesSettings';
import AboutSettings from '../components/Settings/AboutSettings';
import ImportSettings from '../components/Settings/ImportSettings';
import ExportSettings from '../components/Settings/ExportSettings';
import DiscogsSettings from '../components/Settings/DiscogsSettings';
import DiscogsPendingNotice from '../components/Settings/DiscogsPendingNotice';
import DiscogsUnavailableNotice from '../components/Settings/DiscogsUnavailableNotice';
import NotificationsSettings from '../components/Settings/NotificationsSettings';
import { useDiscogsPending } from '../context/DiscogsPendingContext';
import { useNotifications } from '../context/useNotifications';
import { getDiscogsAccount } from '../api/discogsAccount';
import type { DiscogsAccountStatus } from '../types/discogsAccount.types';
import type { PrivateOutletContext } from '../types/auth.types';

type SettingsSection = 'profile' | 'preferences' | 'notifications' | 'discogs' | 'import' | 'about';

const SECTIONS: SettingsSection[] = ['profile', 'preferences', 'notifications', 'discogs', 'import', 'about'];

/** The section named by `?section=` (links such as the wantlist's open Discogs directly); Profile otherwise. */
const sectionFrom = (value: string | null): SettingsSection | null =>
    SECTIONS.includes(value as SettingsSection) ? value as SettingsSection : null;

interface MenuItem {
    id: SettingsSection;
    labelKey: string;
    icon: React.ReactElement<{ size?: number }>;
}

const SettingsPage: React.FC = () => {
    const navigate = useNavigate();
    const { t } = useTranslation();
    const { count: pending } = useDiscogsPending();
    const { count: unreadNotifications } = useNotifications();
    const isAdmin = useOutletContext<PrivateOutletContext | undefined>()?.isAdmin ?? false;
    const [searchParams] = useSearchParams();
    const linkedSection = sectionFrom(searchParams.get('section'));
    const [activeSection, setActiveSection] = useState<SettingsSection>(linkedSection ?? 'profile');
    // A link to a section opens it directly on a phone too, instead of the menu.
    const [showMobileMenu, setShowMobileMenu] = useState(linkedSection === null);
    const [discogsStatus, setDiscogsStatus] = useState<DiscogsAccountStatus | null>(null);
    const [discogsLoadFailed, setDiscogsLoadFailed] = useState(false);

    const loadDiscogsStatus = useCallback(async () => {
        try {
            setDiscogsStatus(await getDiscogsAccount());
            setDiscogsLoadFailed(false);
        } catch (error) {
            console.error('Failed to fetch Discogs account status:', error);
            setDiscogsLoadFailed(true);
        }
    }, []);

    useEffect(() => {
        void loadDiscogsStatus();
    }, [loadDiscogsStatus]);

    const menuItems: MenuItem[] = [
        { id: 'profile', labelKey: 'settings.profile', icon: <User size={18} /> },
        { id: 'preferences', labelKey: 'settings.preferences', icon: <Settings size={18} /> },
        { id: 'notifications', labelKey: 'notifications.title', icon: <Bell size={18} /> },
        // Listed even when the server can't store tokens (no ENCRYPTION_KEY): the section then says why.
        { id: 'discogs', labelKey: 'discogsAccount.title', icon: <Disc3 size={18} /> },
        { id: 'import', labelKey: 'settings.import', icon: <Upload size={18} /> },
        { id: 'about', labelKey: 'settings.about', icon: <Info size={18} /> },
    ];

    const renderContent = () => {
        switch (activeSection) {
            case 'profile':
                return <ProfileSettings />;
            case 'preferences':
                return <PreferencesSettings />;
            case 'notifications':
                return <NotificationsSettings />;
            case 'discogs':
                // The section is always listed, so say what is going on while its status loads, or if it can't.
                if (!discogsStatus) {
                    return discogsLoadFailed
                        ? (
                            <div role="alert" className="alert alert-error text-sm">
                                <span className="flex-1">{t('discogsAccount.loadFailed')}</span>
                                <button className="btn btn-sm" onClick={() => void loadDiscogsStatus()}>{t('errors.retry')}</button>
                            </div>
                        )
                        : <div className="flex justify-center py-8"><span className="loading loading-spinner loading-md" /></div>;
                }
                return discogsStatus.available
                    ? <DiscogsSettings status={discogsStatus} onChanged={loadDiscogsStatus} />
                    : <DiscogsUnavailableNotice isAdmin={isAdmin} variant="settings" setup={discogsStatus.setup} />;
            case 'import':
                return (
                    <div className="flex flex-col gap-6">
                        <ImportSettings />
                        <ExportSettings />
                    </div>
                );
            case 'about':
                return <AboutSettings />;
            default:
                return <ProfileSettings />;
        }
    };

    const handleBack = () => {
        // Check if we are on mobile (using standard md breakpoint logic)
        // If on mobile and showing content, go back to menu
        if (window.innerWidth < 768 && !showMobileMenu) {
            setShowMobileMenu(true);
        } else {
            // Otherwise go back to previous page
            navigate(-1);
        }
    };

    const handleMobileMenuClick = (id: SettingsSection) => {
        setActiveSection(id);
        setShowMobileMenu(false);
    };

    const openDiscogs = () => {
        setActiveSection('discogs');
        setShowMobileMenu(false);
    };

    // Each section carries its own count: Discogs sync changes vs. user notifications.
    const sectionBadgeCount = (id: SettingsSection) => {
        if (id === 'discogs') return pending;
        if (id === 'notifications') return unreadNotifications;
        return 0;
    };
    const sectionBadgeLabel = (id: SettingsSection, count: number) =>
        id === 'notifications'
            ? t('notifications.badge', { count })
            : t('discogsPending.badge', { count });
    const pendingBadge = (id: SettingsSection) => {
        const count = sectionBadgeCount(id);
        return count > 0
            ? (
                <span
                    className="badge badge-primary badge-sm rounded-full ml-auto tabular-nums"
                    aria-label={sectionBadgeLabel(id, count)}
                >
                    {count}
                </span>
            )
            : null;
    };
    const notice = activeSection === 'discogs' && !showMobileMenu ? null : <DiscogsPendingNotice onReview={openDiscogs} />;

    const activeItemLabel = menuItems.find(i => i.id === activeSection)?.labelKey || 'settings.title';

    return (
        <div className="w-full max-w-4xl mx-auto px-0 md:px-0">
            {/* Mobile Header (Hidden on Desktop) */}
            <div className="flex md:hidden items-center gap-2 mb-4">
                <button onClick={handleBack} className="btn btn-ghost btn-sm gap-1">
                    <ArrowLeft size={16} />
                    <span className="hidden sm:inline">{t('common.back')}</span>
                </button>
                <h1 className="text-xl font-bold flex-1 truncate">
                    {showMobileMenu ? t('settings.title') : t(activeItemLabel)}
                </h1>
            </div>

            {/* Desktop Layout */}
            <div className="hidden md:flex gap-6">
                {/* Sidebar Menu Column */}
                <div className="w-56 shrink-0">
                    {/* Back Button (Aligned with Sidebar) */}
                    <div className="mb-8 flex items-center h-9">
                        <button onClick={() => navigate(-1)} className="btn btn-ghost btn-sm gap-2 -ml-3">
                            <ArrowLeft size={16} /> {t('common.back')}
                        </button>
                    </div>

                    <ul className="menu w-full bg-base-200 rounded-box p-2">
                        {menuItems.map((item) => (
                            <li key={item.id}>
                                <button
                                    onClick={() => setActiveSection(item.id)}
                                    className={`flex items-center gap-3 ${activeSection === item.id ? 'menu-active' : ''}`}
                                >
                                    {item.icon}
                                    {t(item.labelKey)}
                                    {pendingBadge(item.id)}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>

                {/* Content Area Column */}
                <div className="flex-1 min-w-0">
                    {/* Desktop Header (Title only, aligned with Content) */}
                    <div className="mb-8 flex items-center h-9">
                        <h1 className="text-2xl font-bold">{t('settings.title')}</h1>
                    </div>

                    {notice}
                    {renderContent()}
                </div>
            </div>

            {/* Mobile Layout (Hidden on Desktop) */}
            <div className="md:hidden">
                {notice}
                {showMobileMenu ? (
                    /* Mobile Menu Grid */
                    <div className="grid grid-cols-2 auto-rows-fr gap-4 p-2">
                        {menuItems.map((item) => (
                            <button
                                key={item.id}
                                onClick={() => handleMobileMenuClick(item.id)}
                                className="relative card bg-base-200 shadow-card active:scale-95 transition-all w-full h-full min-h-40 flex flex-col items-center justify-center gap-3 p-4 hover:bg-base-300"
                            >
                                {(() => {
                                    const badgeCount = sectionBadgeCount(item.id);
                                    if (badgeCount <= 0) return null;
                                    return (
                                        <span
                                            className="absolute top-3 right-3 min-w-5 h-5 px-1.5 rounded-full bg-primary text-primary-content text-xs font-bold leading-none inline-flex items-center justify-center tabular-nums"
                                            aria-label={sectionBadgeLabel(item.id, badgeCount)}
                                        >
                                            {badgeCount > 99 ? '99+' : String(badgeCount)}
                                        </span>
                                    );
                                })()}
                                <span className="bg-base-100 p-4 rounded-full text-primary shadow-panel">
                                    {React.cloneElement(item.icon, { size: 32 })}
                                </span>
                                <span className="font-bold text-lg text-center leading-tight">{t(item.labelKey)}</span>
                            </button>
                        ))}
                    </div>
                ) : (
                    /* Mobile Content View */
                    <div className="w-full animate-in fade-in slide-in-from-right-4 duration-200">
                        {renderContent()}
                    </div>
                )}
            </div>
        </div>
    );
};

export default SettingsPage;
