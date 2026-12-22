import React, { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
    detectPwaBrowser,
    detectPwaPlatform,
    isRunningStandalone,
    type BeforeInstallPromptEvent,
} from '../utils/pwa';
import { PwaInstallContext, type PwaInstallContextType } from './usePwaInstall';

const STORAGE_KEY = 'musivault.pwaInstallDismissed';

// Per browser, not per account: installing a PWA is a device/browser action.
// Guarded against private-window storage restrictions.
const readDismissed = (): boolean => {
    try {
        return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
        return false;
    }
};

const writeDismissed = (): void => {
    try {
        localStorage.setItem(STORAGE_KEY, '1');
    } catch {
        // Storage unavailable (e.g. private browsing with strict settings).
    }
};

export const PwaInstallProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [isStandalone, setIsStandalone] = useState<boolean>(() => isRunningStandalone());
    const [isDismissed, setIsDismissed] = useState<boolean>(() => readDismissed());
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
    const [isGuideOpen, setIsGuideOpen] = useState<boolean>(false);

    const platform = useMemo(() => detectPwaPlatform(), []);
    const browser = useMemo(() => detectPwaBrowser(), []);

    useEffect(() => {
        const handleBeforeInstallPrompt = (event: Event) => {
            event.preventDefault();
            setDeferredPrompt(event as BeforeInstallPromptEvent);
        };

        const handleAppInstalled = () => {
            setDeferredPrompt(null);
            setIsStandalone(true);
            setIsGuideOpen(false);
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.addEventListener('appinstalled', handleAppInstalled);

        const standaloneQuery =
            typeof window.matchMedia === 'function'
                ? window.matchMedia('(display-mode: standalone)')
                : null;

        const handleDisplayModeChange = (event: MediaQueryListEvent) => {
            if (event.matches) {
                setIsStandalone(true);
                setDeferredPrompt(null);
                setIsGuideOpen(false);
            }
        };

        standaloneQuery?.addEventListener?.('change', handleDisplayModeChange);

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            window.removeEventListener('appinstalled', handleAppInstalled);
            standaloneQuery?.removeEventListener?.('change', handleDisplayModeChange);
        };
    }, []);

    const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
        if (!deferredPrompt) {
            return 'unavailable';
        }

        const promptEvent = deferredPrompt;
        setDeferredPrompt(null);

        try {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice.outcome === 'accepted') {
                setIsStandalone(true);
                setIsGuideOpen(false);
            }
            return choice.outcome;
        } catch {
            return 'dismissed';
        }
    }, [deferredPrompt]);

    const dismissBanner = useCallback(() => {
        writeDismissed();
        setIsDismissed(true);
    }, []);

    const openGuide = useCallback(() => {
        setIsGuideOpen(true);
    }, []);

    const closeGuide = useCallback(() => {
        setIsGuideOpen(false);
    }, []);

    const canPromptInstall = !isStandalone && deferredPrompt !== null;
    const showBanner = !isStandalone && !isDismissed;

    const value = useMemo<PwaInstallContextType>(
        () => ({
            isStandalone,
            platform,
            browser,
            canPromptInstall,
            showBanner,
            promptInstall,
            dismissBanner,
            isGuideOpen,
            openGuide,
            closeGuide,
        }),
        [
            isStandalone,
            platform,
            browser,
            canPromptInstall,
            showBanner,
            promptInstall,
            dismissBanner,
            isGuideOpen,
            openGuide,
            closeGuide,
        ],
    );

    return <PwaInstallContext.Provider value={value}>{children}</PwaInstallContext.Provider>;
};
