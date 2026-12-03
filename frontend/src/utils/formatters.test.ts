import { describe, expect, it } from 'vitest';
import { parseTitle } from './formatters';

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
