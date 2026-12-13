import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Track } from '../../types/collection.types';

interface Props {
    tracks: Track[];
}

/** A release's tracks with position and duration, in two columns from `sm` up. Renders nothing for an empty list. */
const Tracklist: React.FC<Props> = ({ tracks }) => {
    const { t } = useTranslation();

    if (tracks.length === 0) return null;

    return (
        <div className="mb-5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-base-content/60 mb-1">
                {t('album.tracklist')}{' '}
                <span className="normal-case font-normal">({tracks.length})</span>
            </h3>
            <div className="border-t border-base-300 sm:columns-2 sm:gap-x-8">
                {tracks.map((track, index) => {
                    const fullTitle = track.artist ? `${track.title} — ${track.artist}` : track.title;
                    return (
                        <div key={index} className="flex items-baseline gap-2 py-1.5 border-b border-base-300 text-sm break-inside-avoid">
                            <span className="font-mono text-xs text-base-content/50 w-6 shrink-0">{track.position}</span>
                            <span className="flex-1 min-w-0 truncate" title={fullTitle}>{fullTitle}</span>
                            <span className="font-mono tabular-nums text-xs text-base-content/50 shrink-0">{track.duration || '—'}</span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default Tracklist;
