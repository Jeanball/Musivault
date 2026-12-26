import React from 'react';
import { Link, useLocation } from 'react-router';
import { MusivaultMark } from '../Common/BrandIcons';
import { useTranslation } from 'react-i18next';
import { useDiscogsPending } from '../../context/DiscogsPendingContext';
import { useNotifications } from '../../context/useNotifications';

interface NavbarProps {
  username: string;
  isAdmin: boolean;
  onLogout: () => void;
}


const Navbar: React.FC<NavbarProps> = ({ username, isAdmin, onLogout }) => {
  const location = useLocation();
  const { t } = useTranslation();
  const { count: discogsPending } = useDiscogsPending();
  const { count: unreadNotifications } = useNotifications();
  const pending = discogsPending + unreadNotifications;

  /**
   * Which dock entry owns the current page. Detail pages live outside their
   * parent's path (an album is /app/album/:id, not /app/collection/:id), so a
   * plain prefix test would leave the dock unlit as soon as the user drills in.
   */
  const path = location.pathname;
  const pendingBadgeText = pending > 99 ? '99+' : String(pending);
  const startsWithAny = (...prefixes: string[]) => prefixes.some(p => path === p || path.startsWith(`${p}/`));
  const isSearchActive = path === '/app' || startsWithAny('/app/master', '/app/release', '/app/artist');
  const isDiscoverActive = startsWithAny('/app/discover');
  const isCollectionActive = startsWithAny('/app/collection', '/app/album');
  const isWantlistActive = startsWithAny('/app/wantlist');
  const isStatsActive = startsWithAny('/app/stats');
  const isAccountActive = startsWithAny('/app/settings', '/app/admin', '/app/notifications');

  return (
    <>
      {/* --- DESKTOP (Standard) --- */}
      <div className="navbar bg-base-100 rounded-box shadow-panel mb-8 hidden lg:flex">
        <div className="navbar-start">
          {/* leading-none on the wordmark: Bebas is all caps with no descenders,
              so its line box would otherwise sit the name low against the mark. */}
          <Link to="/app" className="flex items-center gap-2.5" aria-label="Musivault">
            <MusivaultMark className="w-10 h-10 shrink-0" />
            <span className="font-brand text-3xl leading-none translate-y-[0.06em] tracking-wide bg-clip-text text-transparent bg-linear-to-r from-primary to-secondary">MUSIVAULT</span>
          </Link>
        </div>

        <div className="navbar-center">
          <ul className="menu menu-horizontal px-1 gap-2">
            <li>
              <Link to="/app" className={isSearchActive ? 'menu-active font-bold' : 'font-medium'}>
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                {t('nav.search', 'Search')}
              </Link>
            </li>
            <li>
              <Link to="/app/discover" className={isDiscoverActive ? 'menu-active font-bold' : 'font-medium'}>
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" /></svg>
                {t('nav.discover', 'Discover')}
              </Link>
            </li>
            <li>
              <Link to="/app/collection" className={isCollectionActive ? 'menu-active font-bold' : 'font-medium'}>
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
                {t('nav.collection', 'Collection')}
              </Link>
            </li>
            <li>
              <Link to="/app/wantlist" className={isWantlistActive ? 'menu-active font-bold' : 'font-medium'}>
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" /></svg>
                {t('nav.wantlist', 'Wantlist')}
              </Link>
            </li>
            <li>
              <Link to="/app/stats" className={isStatsActive ? 'menu-active font-bold' : 'font-medium'}>
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>
                {t('nav.stats', 'Stats')}
              </Link>
            </li>
          </ul>
        </div>

        <div className="navbar-end gap-2">
          {/* User Dropdown */}
          <div className="dropdown dropdown-end">
            <label tabIndex={0} className="btn btn-ghost btn-circle avatar-placeholder avatar border border-base-300 hover:border-primary transition-colors indicator">
              {pending > 0 && (
                <span
                  className="indicator-item min-w-5 h-5 px-1 rounded-full bg-primary text-primary-content text-[0.65rem] font-bold leading-none inline-flex items-center justify-center ring-2 ring-base-100 tabular-nums"
                  aria-hidden="true"
                >
                  {pendingBadgeText}
                </span>
              )}
              <div className="bg-neutral text-neutral-content rounded-full w-10">
                <span className="text-lg font-bold">{username.charAt(0).toUpperCase()}</span>
              </div>
            </label>
            <ul tabIndex={0} className="mt-3 z-1 p-2 shadow-dropdown menu menu-sm dropdown-content bg-base-200/90 backdrop-blur-md rounded-box w-52 border border-base-300">
              <li className="menu-title px-4 py-2">{t('nav.signedInAs', 'Signed in as')} <span className="text-primary truncate block">{username}</span></li>
              <div className="divider my-0"></div>
              <li><Link to="/app/notifications" className="flex justify-between">{t('notifications.title', 'Notifications')}{pending > 0 && <span className="badge badge-primary badge-sm rounded-full tabular-nums" aria-label={t('notifications.badge', { count: pending })}>{pending}</span>}</Link></li>
              <li><Link to="/app/settings">{t('nav.settings', 'Settings')}</Link></li>
              {isAdmin && <li><Link to="/app/admin">{t('nav.administration', 'Administration')}</Link></li>}
              <li><a onClick={onLogout} className="text-error hover:bg-error/10">{t('nav.logout', 'Logout')}</a></li>
            </ul>
          </div>
        </div>
      </div>

      {/* --- MOBILE (Bottom Nav) --- */}
      <div className="dock lg:hidden z-50 bg-base-100/95 backdrop-blur-lg border-t border-base-300 [-webkit-tap-highlight-color:transparent]">
        {/* focusSearch tells the home screen to put the cursor in the field: tapping
            "Search" should start a search, not just land next to one. */}
        <Link to="/app" state={{ focusSearch: true }} className={`${isSearchActive ? 'dock-active text-primary' : 'text-base-content/60 hover:text-primary'} transition-colors`}>
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
          <span className="dock-label text-xs font-medium">{t('nav.search', 'Search')}</span>
        </Link>
        <Link to="/app/discover" className={`${isDiscoverActive ? 'dock-active text-primary' : 'text-base-content/60 hover:text-primary'} transition-colors`}>
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" /></svg>
          <span className="dock-label text-xs font-medium">{t('nav.discover', 'Discover')}</span>
        </Link>
        <Link to="/app/collection" className={`${isCollectionActive || isWantlistActive ? 'dock-active text-primary' : 'text-base-content/60 hover:text-primary'} transition-colors`}>
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
          <span className="dock-label text-xs font-medium">{t('nav.collection', 'Collection')}</span>
        </Link>
        <Link to="/app/stats" className={`${isStatsActive ? 'dock-active text-primary' : 'text-base-content/60 hover:text-primary'} transition-colors`}>
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>
          <span className="dock-label text-xs font-medium">{t('nav.stats', 'Stats')}</span>
        </Link>
        {/*
          The dropdown sits on an inner wrapper, not on the dock item itself:
          daisyUI's `.dropdown` forces `display: inline-block`, which overrides
          the `.dock > *` flex column and leaves the active indicator drawn
          half-off the item. The wrapper fills the cell, so the popup anchors in
          exactly the same place.
        */}
        <div className={`${isAccountActive ? 'dock-active text-primary' : 'text-base-content/60 hover:text-primary'} transition-colors`}>
          <div className="dropdown dropdown-top dropdown-end flex flex-col items-center justify-center w-full h-full">
            <div tabIndex={0} role="button" className="flex flex-col items-center justify-center w-full h-full">
              <span className="relative inline-flex">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                {pending > 0 && (
                  <span
                    className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-content text-[0.625rem] font-bold leading-none inline-flex items-center justify-center ring-2 ring-base-100 tabular-nums"
                    aria-hidden="true"
                  >
                    {pendingBadgeText}
                  </span>
                )}
              </span>
              <span className="dock-label text-xs font-medium">{t('nav.account', 'Account')}</span>
            </div>
            <ul tabIndex={0} className="dropdown-content z-1 menu p-2 shadow-dropdown bg-base-200/95 backdrop-blur-md rounded-box w-56 max-w-[calc(100vw-1rem)] mb-4 border border-base-300">
              {/* A username is one long token: without break-all it can't wrap
                  and pushes the menu past the edge of a phone screen. */}
              <li className="menu-title text-center break-all">{t('nav.hi', 'Hi')}, {username}</li>
              <div className="divider my-0"></div>
              <li><Link to="/app/notifications" className="flex justify-between">{t('notifications.title', 'Notifications')}{pending > 0 && <span className="badge badge-primary badge-sm rounded-full tabular-nums" aria-label={t('notifications.badge', { count: pending })}>{pending}</span>}</Link></li>
              <li><Link to="/app/settings">{t('nav.settings', 'Settings')}</Link></li>
              {isAdmin && <li><Link to="/app/admin">{t('nav.administration', 'Administration')}</Link></li>}
              <li><a onClick={onLogout} className="text-error">{t('nav.logout', 'Logout')}</a></li>
            </ul>
          </div>
        </div>
      </div>
    </>
  );
};

export default Navbar;
