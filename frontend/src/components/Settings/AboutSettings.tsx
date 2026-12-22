import React, { useState, useEffect } from 'react';
import { Download, MonitorDown, Smartphone } from 'lucide-react';

import { useTranslation } from 'react-i18next';
import { getVersion } from '../../api/system';
import type { VersionInfo } from '../../types/system.types';
import { commitLabel, isStableBuild } from '../../utils/buildInfo';
import { usePwaInstall } from '../../context/usePwaInstall';

const AboutSettings: React.FC = () => {
    const { t, i18n } = useTranslation();
    const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
    const { isStandalone, platform, canPromptInstall, promptInstall, openGuide } = usePwaInstall();

    useEffect(() => {
        getVersion()
            .then(setVersionInfo)
            .catch(err => console.error('Failed to fetch version:', err));
    }, []);

    if (!versionInfo) {
        return null;
    }

    const commitDate = versionInfo.commitDate ? new Date(versionInfo.commitDate) : null;

    return (
        <div className="card bg-base-200 shadow-card">
            <div className="card-body">
                <h2 className="card-title flex items-center gap-2">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    {t('settings.about')}
                </h2>

                <div className="stats stats-vertical bg-base-100 shadow-panel">
                    <div className="stat">
                        <div className="stat-title">{t('settings.version')}</div>
                        <div className="stat-value text-primary text-2xl">
                            v{versionInfo.version}
                            {versionInfo.channel && !isStableBuild(versionInfo) && (
                                <span className="text-warning text-base ml-2">({versionInfo.channel})</span>
                            )}
                        </div>
                        <div className="stat-desc">{t('settings.currentRelease')}</div>
                    </div>

                    <div className="stat">
                        <div className="stat-title">{t('settings.environment')}</div>
                        <div className="stat-value text-xl capitalize">{versionInfo.environment}</div>
                        <div className="stat-desc">{t('settings.runningMode')}</div>
                    </div>

                    <div className="stat">
                        <div className="stat-title">{t('settings.commitDate')}</div>
                        <div className="stat-value text-sm">
                            {commitDate
                                ? commitDate.toLocaleDateString(i18n.language, {
                                    year: 'numeric',
                                    month: 'long',
                                    day: 'numeric'
                                })
                                : t('settings.unknownValue')}
                        </div>
                        {commitDate && (
                            <div className="stat-desc">{commitDate.toLocaleTimeString(i18n.language)}</div>
                        )}
                    </div>

                    <div className="stat">
                        <div className="stat-title">{t('settings.commit')}</div>
                        <div className="stat-value text-sm font-mono">{commitLabel(versionInfo) ?? t('settings.unknownValue')}</div>
                        <div className="stat-desc">{t('settings.gitSha')}</div>
                    </div>
                </div>

                {!isStandalone && (
                    <div className="mt-4 pt-4 border-t border-base-300 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                            <span className="p-2 rounded-field bg-base-100 text-primary shrink-0">
                                {platform === 'desktop' ? (
                                    <MonitorDown size={18} aria-hidden="true" />
                                ) : (
                                    <Smartphone size={18} aria-hidden="true" />
                                )}
                            </span>
                            <div className="min-w-0">
                                <p className="font-medium text-sm">{t('pwa.settingsTitle')}</p>
                                <p className="text-xs text-base-content/70">{t('pwa.settingsDescription')}</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            {canPromptInstall ? (
                                <button
                                    type="button"
                                    onClick={() => void promptInstall()}
                                    className="btn btn-sm btn-primary gap-1.5"
                                >
                                    <Download size={15} aria-hidden="true" />
                                    {t('pwa.installAction')}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={openGuide}
                                    className="btn btn-sm btn-outline gap-1.5"
                                >
                                    {t('pwa.howToInstall')}
                                </button>
                            )}
                        </div>
                    </div>
                )}

            </div>
        </div>
    );
};

export default AboutSettings;
