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

/**
 * A Discogs release date for display, as precisely as Discogs knows it: "2009-11-03" is a full date in the
 * user's language, "2009-11-00" a month and year, "2009-00-00" or "2009" a year. Anything else is shown as is.
 * Discogs writes unknown parts as "00".
 */
export const formatReleaseDate = (released: string, locale: string): string => {
    const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(released.trim());
    if (!match) return released;
    const year = Number(match[1]);
    const month = Number(match[2] ?? 0);
    const day = Number(match[3] ?? 0);
    // Discogs writes "0000-00-00" for a date it doesn't know: nothing to show, so the caller can use the year.
    if (year === 0) return '';
    // UTC, so the date doesn't move a day in time zones west of Greenwich.
    const date = new Date(Date.UTC(year, Math.max(month, 1) - 1, Math.max(day, 1)));
    if (month >= 1 && month <= 12 && day >= 1) return date.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
    if (month >= 1 && month <= 12) return date.toLocaleDateString(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' });
    return String(year);
};
