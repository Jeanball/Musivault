import { describe, expect, it } from 'vitest';
import { formatReleaseDate, parseTitle } from './formatters';

describe('parseTitle', () => {
    it('splits "Artist - Album"', () => {
        expect(parseTitle('Bane - Give Blood')).toEqual({ artist: 'Bane', album: 'Give Blood' });
    });

    it('keeps a " - " inside the album title', () => {
        expect(parseTitle('Various - Hangover Heartattack - A Tribute To Poison Idea')).toEqual({
            artist: 'Various',
            album: 'Hangover Heartattack - A Tribute To Poison Idea'
        });
    });

    it('strips the Discogs "(n)" suffix from the artist', () => {
        expect(parseTitle('Bane (2) - Holding This Moment')).toEqual({ artist: 'Bane', album: 'Holding This Moment' });
    });

    it('returns the whole title as the album when there is no separator', () => {
        expect(parseTitle('Untitled')).toEqual({ artist: '', album: 'Untitled' });
    });
});

describe('formatReleaseDate', () => {
    it('shows a full date in the given language', () => {
        expect(formatReleaseDate('2009-11-03', 'en')).toBe('November 3, 2009');
        expect(formatReleaseDate('2009-11-03', 'de')).toBe('3. November 2009');
    });

    it('shows a month and year when the day is unknown', () => {
        expect(formatReleaseDate('2009-11-00', 'en')).toBe('November 2009');
        expect(formatReleaseDate('2009-11', 'en')).toBe('November 2009');
    });

    it('shows only the year when the month is unknown', () => {
        expect(formatReleaseDate('2009-00-00', 'en')).toBe('2009');
        expect(formatReleaseDate('2009', 'en')).toBe('2009');
    });

    it('does not move the day in time zones west of Greenwich', () => {
        const zone = process.env.TZ;
        process.env.TZ = 'America/Los_Angeles';
        try {
            expect(formatReleaseDate('2009-11-01', 'en')).toBe('November 1, 2009');
        } finally {
            process.env.TZ = zone;
        }
    });

    it('returns nothing for a date Discogs does not know, so the year can be used instead', () => {
        expect(formatReleaseDate('0000-00-00', 'en')).toBe('');
    });

    it('returns what it cannot read unchanged', () => {
        expect(formatReleaseDate('Autumn 2009', 'en')).toBe('Autumn 2009');
        expect(formatReleaseDate('', 'en')).toBe('');
    });
});
