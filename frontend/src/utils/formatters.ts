/**
 * Strips the disambiguation suffix Discogs appends to a name that isn't unique
 * (e.g. " (2)"). Applies to artists and labels alike — "Columbia (2)" and
 * "Columbia" are the same imprint and must group together.
 * Example: "Alpha Wolf (2)" -> "Alpha Wolf"
 */
export const stripDiscogsSuffix = (name: string): string => {
    if (!name) return '';
    return name.replace(/\s\(\d+\)$/, '');
};

/** Under 10 km a decimal is meaningful; beyond that it is noise. */
export const formatDistance = (km: number, locale: string): string => {
    const value = km < 10 ? km.toFixed(1) : Math.round(km).toString();
    return new Intl.NumberFormat(locale).format(Number(value));
};

/**
 * Split a Discogs search title, "Artist - Album", into its two parts.
 * Splits at the first " - ", like the backend's `cleanAlbumTitle`: album titles often contain " - "
 * ("Hangover Heartattack - A Tribute To Poison Idea"), artist names almost never do. A title with
 * no " - " is returned as the album with an empty artist.
 */
export const parseTitle = (fullTitle: string): { artist: string; album: string } => {
    const separator = ' - ';
    const index = fullTitle.indexOf(separator);
    if (index === -1) return { artist: '', album: fullTitle };
    return {
        artist: stripDiscogsSuffix(fullTitle.slice(0, index).trim()),
        album: fullTitle.slice(index + separator.length).trim() || fullTitle
    };
};
