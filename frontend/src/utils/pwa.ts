export type PwaPlatform = 'ios' | 'android' | 'desktop';
export type PwaBrowser = 'safari' | 'firefox' | 'chromium' | 'other';

export interface BeforeInstallPromptEvent extends Event {
    readonly platforms: string[];
    readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    prompt: () => Promise<void>;
}

const STANDALONE_MEDIA_QUERIES = [
    '(display-mode: standalone)',
    '(display-mode: fullscreen)',
    '(display-mode: minimal-ui)',
    '(display-mode: window-controls-overlay)',
] as const;

interface NavigatorWithStandalone extends Navigator {
    standalone?: boolean;
}

/**
 * Identify whether the user is on iOS/iPadOS, Android, or Desktop.
 * iPadOS 13+ reports a Macintosh user agent with multiple touch points.
 */
export function detectPwaPlatform(
    userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
    maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0,
): PwaPlatform {
    if (/iPad|iPhone|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) {
        return 'ios';
    }
    if (/Android/i.test(userAgent)) {
        return 'android';
    }
    return 'desktop';
}

/**
 * Identify the browser family so manual install instructions match the user's browser UI.
 */
export function detectPwaBrowser(
    userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
): PwaBrowser {
    if (/Firefox|FxiOS/i.test(userAgent)) {
        return 'firefox';
    }
    if (/Chrome|Chromium|Edg|OPR|Vivaldi|SamsungBrowser|CriOS|EdgiOS/i.test(userAgent)) {
        return 'chromium';
    }
    if (/Safari/i.test(userAgent)) {
        return 'safari';
    }
    return 'other';
}

/**
 * True when Musivault is already running as an installed Web App (PWA)
 * rather than inside a normal browser tab.
 */
export function isRunningStandalone(): boolean {
    if (typeof window === 'undefined') {
        return false;
    }

    if (typeof window.matchMedia === 'function') {
        for (const query of STANDALONE_MEDIA_QUERIES) {
            if (window.matchMedia(query).matches) {
                return true;
            }
        }
    }

    if ((navigator as NavigatorWithStandalone).standalone === true) {
        return true;
    }

    if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
        return true;
    }

    return false;
}
