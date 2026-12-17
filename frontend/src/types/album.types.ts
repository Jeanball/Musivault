import type { Label, Track } from './collection.types';

export interface FormatDetails {
    name: string;
    descriptions: string[];
    text: string;
}

export interface AlbumDetails {
    discogsId: number;
    master_id?: number;
    title: string;
    artist: string;
    year: string;
    thumb: string;
    cover_image: string;
    /** Broad Discogs genres, kept apart from the styles shown as "Generi". */
    genres?: string[];
    styles?: string[];
    availableFormats?: FormatDetails[];
    /** Country of the pressing; empty when Discogs has none. */
    country?: string;
    /** The release date as Discogs gives it ("2009-11-03", or only "2009-11" / "2009-00-00" when less is known). */
    released?: string;
    labels?: Label[];
    tracklist?: Track[];
}
