import React, { useState } from 'react';
import {
    Check,
    Download,
    Monitor,
    MonitorDown,
    MoreVertical,
    Share,
    Smartphone,
    SquarePlus,
    X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePwaInstall } from '../../context/usePwaInstall';
import type { PwaPlatform } from '../../utils/pwa';
import { MusivaultMark } from '../Common/BrandIcons';

interface StepItem {
    icon: React.ReactNode;
    text: string;
}

const PLATFORMS: PwaPlatform[] = ['desktop', 'android', 'ios'];

const PwaInstallModal: React.FC = () => {
    const { t } = useTranslation();
    const {
        platform,
        browser,
        canPromptInstall,
        promptInstall,
        isGuideOpen,
        closeGuide,
    } = usePwaInstall();

    const [manualPlatform, setManualPlatform] = useState<PwaPlatform | null>(null);
    const selectedPlatform = manualPlatform ?? platform;

    const handleClose = () => {
        setManualPlatform(null);
        closeGuide();
    };

    if (!isGuideOpen) {
        return null;
    }

    const isSafariDesktop = selectedPlatform === 'desktop' && platform === 'desktop' && browser === 'safari';
    const isFirefoxDesktop = selectedPlatform === 'desktop' && platform === 'desktop' && browser === 'firefox';

    const getSteps = (target: PwaPlatform): StepItem[] => {
        if (target === 'ios') {
            return [
                { icon: <Share size={16} aria-hidden="true" />, text: t('pwa.steps.ios.step1') },
                { icon: <SquarePlus size={16} aria-hidden="true" />, text: t('pwa.steps.ios.step2') },
                { icon: <Check size={16} aria-hidden="true" />, text: t('pwa.steps.ios.step3') },
            ];
        }

        if (target === 'android') {
            return [
                { icon: <MoreVertical size={16} aria-hidden="true" />, text: t('pwa.steps.android.step1') },
                { icon: <Download size={16} aria-hidden="true" />, text: t('pwa.steps.android.step2') },
                { icon: <Check size={16} aria-hidden="true" />, text: t('pwa.steps.android.step3') },
            ];
        }

        if (isSafariDesktop) {
            return [
                { icon: <Share size={16} aria-hidden="true" />, text: t('pwa.steps.desktopSafari.step1') },
                { icon: <SquarePlus size={16} aria-hidden="true" />, text: t('pwa.steps.desktopSafari.step2') },
                { icon: <Check size={16} aria-hidden="true" />, text: t('pwa.steps.desktopSafari.step3') },
            ];
        }

        return [
            { icon: <MonitorDown size={16} aria-hidden="true" />, text: t('pwa.steps.desktop.step1') },
            { icon: <Download size={16} aria-hidden="true" />, text: t('pwa.steps.desktop.step2') },
            { icon: <Check size={16} aria-hidden="true" />, text: t('pwa.steps.desktop.step3') },
        ];
    };

    const steps = getSteps(selectedPlatform);

    return (
        <dialog
            className="modal modal-open modal-middle px-2 sm:px-4"
            onCancel={handleClose}
            data-testid="pwa-install-modal"
        >
            <div className="modal-box max-w-md border border-base-300">
                <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <MusivaultMark className="w-9 h-9 shrink-0" />
                        <div className="min-w-0">
                            <h3 className="font-bold text-lg leading-tight">{t('pwa.modalTitle')}</h3>
                            <p className="text-xs sm:text-sm text-base-content/70 mt-0.5">
                                {t('pwa.modalSubtitle')}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="btn btn-ghost btn-sm btn-square shrink-0"
                        aria-label={t('common.close')}
                    >
                        <X size={16} aria-hidden="true" />
                    </button>
                </div>

                {/* Platform tabs, defaulting to the user's detected device */}
                <div role="tablist" className="tabs tabs-box bg-base-200 w-full grid grid-cols-3 mb-5">
                    {PLATFORMS.map((tab) => {
                        const Icon = tab === 'desktop' ? Monitor : Smartphone;
                        const active = selectedPlatform === tab;
                        return (
                            <button
                                key={tab}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => setManualPlatform(tab)}
                                className={`tab gap-1.5 text-xs sm:text-sm ${active ? 'tab-active font-semibold' : ''}`}
                            >
                                <Icon size={14} aria-hidden="true" />
                                <span>{t(`pwa.platforms.${tab}`)}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Native 1-click install CTA when viewing the active platform and prompt is ready */}
                {selectedPlatform === platform && canPromptInstall && (
                    <div className="mb-4">
                        <button
                            type="button"
                            onClick={() => void promptInstall()}
                            className="btn btn-primary btn-sm w-full gap-2"
                        >
                            <Download size={15} aria-hidden="true" />
                            {t('pwa.installNow')}
                        </button>
                    </div>
                )}

                <ol className="space-y-3">
                    {steps.map((step, index) => (
                        <li
                            key={index}
                            className="flex items-start gap-3 p-2.5 rounded-field bg-base-200/60 border border-base-300/60 text-sm"
                        >
                            <span className="w-7 h-7 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
                                {step.icon}
                            </span>
                            <span className="leading-relaxed text-base-content/90">{step.text}</span>
                        </li>
                    ))}
                </ol>

                {isFirefoxDesktop && (
                    <p className="mt-3 text-xs text-base-content/60 leading-relaxed">
                        {t('pwa.firefoxDesktopNote')}
                    </p>
                )}

                <div className="modal-action mt-5">
                    <button type="button" className="btn btn-sm btn-ghost" onClick={handleClose}>
                        {t('common.close')}
                    </button>
                </div>
            </div>
            <form method="dialog" className="modal-backdrop">
                <button type="button" onClick={handleClose}>close</button>
            </form>
        </dialog>
    );
};

export default PwaInstallModal;
