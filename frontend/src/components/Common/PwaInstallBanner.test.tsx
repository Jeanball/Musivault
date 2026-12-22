import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PwaInstallProvider } from '../../context/PwaInstallContext';
import PwaInstallBanner from './PwaInstallBanner';
import PwaInstallModal from '../Modal/PwaInstallModal';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string) => key,
    }),
}));

const renderInstallUi = () =>
    render(
        <PwaInstallProvider>
            <PwaInstallBanner />
            <PwaInstallModal />
        </PwaInstallProvider>,
    );

describe('PwaInstallBanner and PwaInstallModal', () => {
    const originalMatchMedia = window.matchMedia;

    beforeEach(() => {
        localStorage.clear();
        window.matchMedia = originalMatchMedia;
    });

    afterEach(() => {
        window.matchMedia = originalMatchMedia;
    });

    it('shows the subtle banner in browser mode and opens the multi-platform guide modal', () => {
        renderInstallUi();

        expect(screen.getByTestId('pwa-install-banner')).toBeInTheDocument();
        expect(screen.getByText('pwa.bannerText')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'pwa.howToInstall' }));

        expect(screen.getByTestId('pwa-install-modal')).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'pwa.platforms.desktop', hidden: true })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'pwa.platforms.android', hidden: true })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'pwa.platforms.ios', hidden: true })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('tab', { name: 'pwa.platforms.ios', hidden: true }));
        expect(screen.getByText('pwa.steps.ios.step1')).toBeInTheDocument();
    });

    it('uses the native install prompt when beforeinstallprompt fires', async () => {
        renderInstallUi();

        const prompt = vi.fn().mockResolvedValue(undefined);
        const beforeInstallEvent = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
            platforms: ['web'],
            prompt,
            userChoice: Promise.resolve({ outcome: 'accepted' as const, platform: 'web' }),
        });

        act(() => {
            window.dispatchEvent(beforeInstallEvent);
        });

        expect(beforeInstallEvent.defaultPrevented).toBe(true);

        const installButton = screen.getByRole('button', { name: 'pwa.installAction' });
        fireEvent.click(installButton);

        expect(prompt).toHaveBeenCalledTimes(1);
        await waitFor(() => {
            expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
        });
    });

    it('dismisses the banner and persists the preference in localStorage', () => {
        const { unmount } = renderInstallUi();

        fireEvent.click(screen.getByRole('button', { name: 'pwa.dismiss' }));
        expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
        expect(localStorage.getItem('musivault.pwaInstallDismissed')).toBe('1');

        unmount();
        renderInstallUi();
        expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
    });

    it('renders nothing when already running in standalone mode', () => {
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

        renderInstallUi();
        expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
    });
});
