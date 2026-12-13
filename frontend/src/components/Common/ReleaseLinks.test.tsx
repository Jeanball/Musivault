import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ReleaseLinks from './ReleaseLinks';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));

describe('ReleaseLinks', () => {
    it('links to the release on Discogs and to a Spotify search for the artist and title', () => {
        render(<ReleaseLinks discogsId={2391145} artist="Slayer" title="World Painted Blood" />);

        expect(screen.getByRole('link', { name: 'album.viewOnDiscogs' })).toHaveAttribute('href', 'https://www.discogs.com/release/2391145');
        expect(screen.getByRole('link', { name: 'album.listenOnSpotify' }))
            .toHaveAttribute('href', 'https://open.spotify.com/search/Slayer%20World%20Painted%20Blood');
    });

    it('opens both in a new tab without leaking the opener', () => {
        render(<ReleaseLinks discogsId={1} artist="A" title="B" />);

        for (const link of screen.getAllByRole('link')) {
            expect(link).toHaveAttribute('target', '_blank');
            expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
        }
    });

    it('encodes characters that would break the Spotify address', () => {
        render(<ReleaseLinks discogsId={1} artist="Guns N' Roses" title="Use Your Illusion I & II" />);

        expect(screen.getByRole('link', { name: 'album.listenOnSpotify' }).getAttribute('href'))
            .toBe("https://open.spotify.com/search/Guns%20N'%20Roses%20Use%20Your%20Illusion%20I%20%26%20II");
    });

    it('leaves out Discogs when there is no release id', () => {
        render(<ReleaseLinks artist="A" title="B" />);

        expect(screen.queryByRole('link', { name: 'album.viewOnDiscogs' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'album.listenOnSpotify' })).toBeInTheDocument();
    });
});
