import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectPwaBrowser, detectPwaPlatform, isRunningStandalone } from './pwa';

describe('pwa utils', () => {
    const originalMatchMedia = window.matchMedia;

    afterEach(() => {
        window.matchMedia = originalMatchMedia;
        delete (navigator as Navigator & { standalone?: boolean }).standalone;
        Object.defineProperty(document, 'referrer', { value: '', configurable: true });
    });

    describe('detectPwaPlatform', () => {
        it('detects iPhone and iPad user agents as ios', () => {
            expect(
                detectPwaPlatform(
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
                    5,
                ),
            ).toBe('ios');
        });

        it('detects iPadOS reporting Macintosh with touch points as ios', () => {
            expect(
                detectPwaPlatform(
                    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
                    5,
                ),
            ).toBe('ios');
        });

        it('detects Android user agents as android', () => {
            expect(
                detectPwaPlatform(
                    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
                    5,
                ),
            ).toBe('android');
        });

        it('detects desktop Linux, Windows, and macOS as desktop', () => {
            expect(
                detectPwaPlatform(
                    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
                    0,
                ),
            ).toBe('desktop');
            expect(
                detectPwaPlatform(
                    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
                    0,
                ),
            ).toBe('desktop');
        });
    });

    describe('detectPwaBrowser', () => {
        it('identifies chromium, safari, and firefox', () => {
            expect(detectPwaBrowser('Mozilla/5.0 Chrome/125.0.0.0 Safari/537.36')).toBe('chromium');
            expect(detectPwaBrowser('Mozilla/5.0 Version/17.4 Safari/605.1.15')).toBe('safari');
            expect(detectPwaBrowser('Mozilla/5.0 Gecko/20100101 Firefox/126.0')).toBe('firefox');
        });
    });

    describe('isRunningStandalone', () => {
        it('returns false in a standard browser tab', () => {
            expect(isRunningStandalone()).toBe(false);
        });

        it('returns true when display-mode standalone matches', () => {
            window.matchMedia = vi.fn().mockImplementation((query: string) => ({
                matches: query === '(display-mode: standalone)',
                media: query,
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            }));

            expect(isRunningStandalone()).toBe(true);
        });

        it('returns true when iOS navigator.standalone is true', () => {
            Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
            expect(isRunningStandalone()).toBe(true);
        });

        it('returns true when launched from an Android TWA referrer', () => {
            Object.defineProperty(document, 'referrer', {
                value: 'android-app://com.example.musivault',
                configurable: true,
            });
            expect(isRunningStandalone()).toBe(true);
        });
    });
});
