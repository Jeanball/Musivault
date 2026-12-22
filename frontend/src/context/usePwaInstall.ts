import { createContext, useContext } from 'react';
import type { PwaBrowser, PwaPlatform } from '../utils/pwa';

export interface PwaInstallContextType {
    /** True when the app is already running as an installed Web App (standalone). */
    isStandalone: boolean;
    /** Detected device family for platform-specific install guidance. */
    platform: PwaPlatform;
    /** Detected browser family for tailored instructions. */
    browser: PwaBrowser;
    /** True when the browser provided a native install prompt (Chromium/Android/Desktop). */
    canPromptInstall: boolean;
    /** True when the subtle browser-mode install hint should be shown. */
    showBanner: boolean;
    /** Trigger the native browser install prompt when available. */
    promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
    /** Dismiss the subtle banner for this browser. */
    dismissBanner: () => void;
    /** Whether the step-by-step installation guide modal is open. */
    isGuideOpen: boolean;
    /** Open the installation guide modal. */
    openGuide: () => void;
    /** Close the installation guide modal. */
    closeGuide: () => void;
}

const noop = () => undefined;
const noopPrompt = async (): Promise<'unavailable'> => 'unavailable';

export const PwaInstallContext = createContext<PwaInstallContextType>({
    isStandalone: false,
    platform: 'desktop',
    browser: 'other',
    canPromptInstall: false,
    showBanner: false,
    promptInstall: noopPrompt,
    dismissBanner: noop,
    isGuideOpen: false,
    openGuide: noop,
    closeGuide: noop,
});

export const usePwaInstall = () => useContext(PwaInstallContext);
