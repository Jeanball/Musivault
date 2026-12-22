import React from 'react';
import { Download, MonitorDown, Smartphone, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePwaInstall } from '../../context/usePwaInstall';

/**
 * Subtle, dismissible bar shown only when Musivault is opened in a regular
 * browser tab (hidden once installed/running standalone). Offers a direct
 * 1-click install on browsers that fire `beforeinstallprompt`, or opens the
 * tailored desktop/Android/iOS instructions modal otherwise.
 */
const PwaInstallBanner: React.FC = () => {
    const { t } = useTranslation();
    const {
        platform,
        canPromptInstall,
        showBanner,
        promptInstall,
        dismissBanner,
        openGuide,
    } = usePwaInstall();

    if (!showBanner) {
        return null;
    }

    const DeviceIcon = platform === 'desktop' ? MonitorDown : Smartphone;

    return (
        <div
            role="region"
            aria-label={t('pwa.bannerAriaLabel')}
            data-testid="pwa-install-banner"
            className="mb-4 lg:-mt-4 lg:mb-6 flex items-center justify-between gap-3 px-3.5 py-2 rounded-box bg-base-200/70 border border-base-300/80 text-xs sm:text-sm text-base-content/75"
        >
            <div className="flex items-center gap-2.5 min-w-0">
                <DeviceIcon size={16} className="text-primary/80 shrink-0" aria-hidden="true" />
                <span className="leading-snug">{t('pwa.bannerText')}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
                {canPromptInstall ? (
                    <button
                        type="button"
                        onClick={() => void promptInstall()}
                        className="btn btn-xs btn-primary btn-soft gap-1"
                    >
                        <Download size={13} aria-hidden="true" />
                        {t('pwa.installAction')}
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={openGuide}
                        className="btn btn-xs btn-ghost border border-base-300 hover:border-primary/50"
                    >
                        {t('pwa.howToInstall')}
                    </button>
                )}

                <button
                    type="button"
                    onClick={dismissBanner}
                    className="btn btn-ghost btn-xs btn-square text-base-content/50 hover:text-base-content"
                    aria-label={t('pwa.dismiss')}
                >
                    <X size={14} aria-hidden="true" />
                </button>
            </div>
        </div>
    );
};

export default PwaInstallBanner;
