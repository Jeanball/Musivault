import React from 'react';
import { useTranslation } from 'react-i18next';
import { DiscogsIcon, SpotifyIcon } from './BrandIcons';

interface Props {
    /** The release's Discogs id; without one there is no Discogs page to link to. */
    discogsId?: number;
    artist: string;
    title: string;
}

/**
 * Two buttons for a release: its page on Discogs, and a Spotify search for the artist and title (Spotify has no
 * lookup by Discogs release, so it is a search). Meant for a `flex` row: they share its width.
 */
const ReleaseLinks: React.FC<Props> = ({ discogsId, artist, title }) => {
    const { t } = useTranslation();

    return (
        <>
            <a
                href={`https://open.spotify.com/search/${encodeURIComponent(`${artist} ${title}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm flex-1 btn-spotify"
                aria-label={t('album.listenOnSpotify')}
            >
                <SpotifyIcon className="w-3.5 h-3.5" />
                Spotify
            </a>
            {discogsId && (
                <a
                    href={`https://www.discogs.com/release/${discogsId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm flex-1 btn-discogs"
                    aria-label={t('album.viewOnDiscogs')}
                >
                    <DiscogsIcon className="w-3.5 h-3.5" />
                    Discogs
                </a>
            )}
        </>
    );
};

export default ReleaseLinks;
