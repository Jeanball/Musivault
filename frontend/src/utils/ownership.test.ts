import { describe, expect, it } from 'vitest';
import { artistKeys, buildOwnedIndex, copyFitsFormats, formatKey, masterFormatTags, matchAlbum, matchRelease, ownershipOfResult, ownsFormat } from './ownership';
import type { DiscogsResult } from '../types/discogs.types';
import type { CollectionItem } from '../types/collection.types';

const item = (id: string, discogsId: number | undefined, artist: string, title: string, format = { name: 'Vinyl', descriptions: ['LP'], text: '' }): CollectionItem => ({
    _id: id, album: { _id: `a${id}`, title, artist, cover_image: '', thumb: '', year: '1985', discogsId }, format, addedAt: '2026-01-01'
});

const owned = [
    item('1', 100, 'Carnivore', 'Carnivore'),
    item('2', 200, 'Carnivore', 'Carnivore', { name: 'CD', descriptions: ['Album'], text: '' }),
    item('3', undefined, 'Björk', 'Homogenic'),
    item('4', 300, 'Death (2)', 'Symbolic'),
    item('5', 400, 'Kill Your Idols, Crime In Stereo', 'Kill Your Idols / Crime In Stereo'),
    item('6', 401, 'Kill Your Idols, Crime In Stereo', 'Kill Your Idols / Crime In Stereo'),
    item('7', 500, 'Various', 'Live'),
    item('8', 600, 'AC/DC', 'Powerage'),
];

describe('ownership', () => {
    const index = buildOwnedIndex(owned);

    it('finds the copies of a release by its Discogs id, and the other pressings of the album apart from them', () => {
        const { exact, others } = matchRelease(index, 100, 'Carnivore', 'Carnivore');

        expect(exact.map(i => i._id)).toEqual(['1']);
        expect(others.map(i => i._id)).toEqual(['2']);
    });

    it('owns nothing of a release that is not in the collection, but still sees the album under another pressing', () => {
        const { exact, others } = matchRelease(index, 999, 'Carnivore', 'Carnivore');

        expect(exact).toEqual([]);
        expect(others.map(i => i._id)).toEqual(['1', '2']);
    });

    it('matches an album by artist and title across spellings: accents, case, punctuation and the Discogs suffix', () => {
        expect(matchAlbum(index, 'BJORK', 'homogenic').map(i => i._id)).toEqual(['3']);
        expect(matchAlbum(index, 'Death', 'Symbolic').map(i => i._id)).toEqual(['4']);
        expect(artistKeys('Death (2)')).toEqual(artistKeys('Death'));
    });

    it('finds a manually added album, which has no release id, by artist and title only', () => {
        expect(matchRelease(index, 555, 'Björk', 'Homogenic')).toMatchObject({ exact: [], others: [{ _id: '3' }] });
    });

    it('finds nothing in an empty collection, and for a different album', () => {
        expect(matchRelease(buildOwnedIndex([]), 100, 'Carnivore', 'Carnivore')).toEqual({ exact: [], others: [] });
        expect(matchAlbum(index, 'Carnivore', 'Retaliation')).toEqual([]);
    });

    it('tells which formats of a release are owned, as the server tells copies apart', () => {
        const { exact } = matchRelease(index, 100, 'Carnivore', 'Carnivore');

        expect(ownsFormat(exact, { name: 'Vinyl', descriptions: ['LP'], text: '' })).toBe(true);
        expect(ownsFormat(exact, { name: 'Vinyl', descriptions: ['LP', 'Stereo'], text: '' })).toBe(false);
        expect(ownsFormat(exact, { name: 'CD', descriptions: ['Album'], text: '' })).toBe(false);
        expect(formatKey({ name: 'Vinyl', descriptions: [], text: 'Red' })).not.toBe(formatKey({ name: 'Vinyl', descriptions: [], text: '' }));
    });
});

describe('ownershipOfResult', () => {
    const index = buildOwnedIndex(owned);
    const hit = (type: 'master' | 'release', id: number, title: string): DiscogsResult => ({ id, type, title, thumb: '', year: '1985' });

    it('says a release hit is owned when its Discogs id is in the collection', () => {
        expect(ownershipOfResult(index, hit('release', 100, 'Carnivore - Carnivore'))).toEqual({ kind: 'owned', count: 1 });
    });

    it('says another pressing is owned for a release hit that is not, when the album is', () => {
        expect(ownershipOfResult(index, hit('release', 999, 'Carnivore - Carnivore'))).toEqual({ kind: 'other', count: 2 });
    });

    it('compares a master hit by artist and title only, as it stands for every pressing', () => {
        expect(ownershipOfResult(index, hit('master', 100, 'Carnivore - Carnivore'))).toEqual({ kind: 'album', count: 2 });
        expect(ownershipOfResult(index, hit('master', 5, 'Carnivore - Retaliation'))).toBeNull();
    });

    it('reads the artist from the page on a list without artists in the titles', () => {
        expect(ownershipOfResult(index, hit('release', 300, 'Symbolic'), 'Death')).toEqual({ kind: 'owned', count: 1 });
        expect(ownershipOfResult(index, hit('master', 6, 'Symbolic'), 'Death')).toEqual({ kind: 'album', count: 1 });
        expect(ownershipOfResult(index, hit('master', 6, 'Symbolic'), 'Someone Else')).toBeNull();
    });
});

describe('split albums and artist lists', () => {
    const index = buildOwnedIndex(owned);

    it('finds a split stored under all its artists from either artist, and from the artists joined or separated', () => {
        const ids = (artist: string) => matchAlbum(index, artist, 'Kill Your Idols / Crime In Stereo').map(i => i._id);

        expect(ids('Kill Your Idols')).toEqual(['5', '6']);
        expect(ids('Crime In Stereo')).toEqual(['5', '6']);
        expect(ids('Kill Your Idols, Crime In Stereo')).toEqual(['5', '6']);
        expect(ids('Kill Your Idols / Crime In Stereo')).toEqual(['5', '6']);
    });

    it('needs a shared artist: the same title by someone else is another album', () => {
        expect(matchAlbum(index, 'Someone Else', 'Live')).toEqual([]);
        expect(matchAlbum(index, 'Various', 'Live').map(i => i._id)).toEqual(['7']);
        expect(matchAlbum(index, '', 'Live')).toEqual([]);
    });

    it('needs the title too: another album by a shared artist is not a match', () => {
        expect(matchAlbum(index, 'Kill Your Idols', 'Funeral For A Feeling')).toEqual([]);
    });

    it('does not split a name that contains a slash', () => {
        expect(artistKeys('AC/DC')).toEqual(['acdc']);
        expect(matchAlbum(index, 'AC/DC', 'Powerage').map(i => i._id)).toEqual(['8']);
    });

    it('marks a split on an artist page as owned from one of its releases', () => {
        const hit: DiscogsResult = { id: 400, type: 'release', title: 'Kill Your Idols / Crime In Stereo', thumb: '', year: '2003' };
        expect(ownershipOfResult(index, hit, 'Kill Your Idols')).toEqual({ kind: 'owned', count: 1 });
        expect(ownershipOfResult(index, { ...hit, id: 9, type: 'master' }, 'Kill Your Idols')).toEqual({ kind: 'album', count: 2 });
    });
});

describe('ownership, formats', () => {
    const seven = { name: 'Vinyl', descriptions: ['7"', '33 ⅓ RPM'], text: '' };
    const lp = { name: 'Vinyl', descriptions: ['LP', 'Album'], text: '' };
    const cd = { name: 'CD', descriptions: ['Album'], text: '' };
    const funeral = [
        item('1', 1, 'Kill Your Idols', 'Funeral For A Feeling', lp),
        item('2', 2, 'Kill Your Idols', 'Funeral For A Feeling', lp),
        item('3', 3, 'Kill Your Idols', 'Funeral For A Feeling', seven),
        item('4', 4, 'Kill Your Idols', 'Funeral For A Feeling', seven),
    ];
    const index = buildOwnedIndex(funeral);

    it('keeps the 7" out of the LP master and the LP out of the 7" master, though title and artist are the same', () => {
        expect(matchAlbum(index, 'Kill Your Idols', 'Funeral For A Feeling', ['Vinyl', 'LP', 'Album']).map(i => i._id)).toEqual(['1', '2']);
        expect(matchAlbum(index, 'Kill Your Idols', 'Funeral For A Feeling', ['Vinyl', '7"']).map(i => i._id)).toEqual(['3', '4']);
    });

    it('does not judge by medium: a master listed with its CD tags still finds the vinyl copy of the album', () => {
        // Discogs' master search gives the tags of the main release only: "CD, EP" for an album that also came out on 10".
        const anthems = buildOwnedIndex([item('1', 1, 'Anthrax', 'Anthems', { name: 'Vinyl', descriptions: ['10"', 'EP'], text: '' })]);

        expect(matchAlbum(anthems, 'Anthrax', 'Anthems', ['CD', 'EP']).map(i => i._id)).toEqual(['1']);
        const cdOnly = buildOwnedIndex([item('5', 5, 'Kill Your Idols', 'Funeral For A Feeling', cd)]);
        expect(matchAlbum(cdOnly, 'Kill Your Idols', 'Funeral For A Feeling', ['Vinyl', 'LP', 'Album']).map(i => i._id)).toEqual(['5']);
    });

    it('rules nothing out without format tags, or tags that say nothing about size or medium', () => {
        expect(matchAlbum(index, 'Kill Your Idols', 'Funeral For A Feeling')).toHaveLength(4);
        expect(matchAlbum(index, 'Kill Your Idols', 'Funeral For A Feeling', [])).toHaveLength(4);
        expect(matchAlbum(index, 'Kill Your Idols', 'Funeral For A Feeling', ['Album'])).toHaveLength(4);
    });

    it('treats a 12" like an LP, and a copy without a size as fitting any record', () => {
        expect(copyFitsFormats(item('9', 9, 'A', 'B', { name: 'Vinyl', descriptions: ['12"', 'EP'], text: '' }), ['Vinyl', 'LP'])).toBe(true);
        expect(copyFitsFormats(item('9', 9, 'A', 'B', { name: 'Vinyl', descriptions: [], text: '' }), ['Vinyl', '7"'])).toBe(true);
        expect(copyFitsFormats(item('9', 9, 'A', 'B', seven), ['Vinyl', 'LP'])).toBe(false);
    });

    it('counts a master hit by its own formats, so the two masters do not share copies', () => {
        const master = (id: number, format: string[]): DiscogsResult => ({ id, type: 'master', title: 'Funeral For A Feeling', thumb: '', year: '2001', format });

        expect(ownershipOfResult(index, master(1, ['Vinyl', 'LP', 'Album']), 'Kill Your Idols')).toEqual({ kind: 'album', count: 2 });
        expect(ownershipOfResult(index, master(2, ['Vinyl', '7"']), 'Kill Your Idols')).toEqual({ kind: 'album', count: 2 });
    });

    it('does not credit a promo or sampler to the retail album you own', () => {
        const retail = buildOwnedIndex([item('1', 1, 'Anthrax', 'Stomp 442', { name: 'CD', descriptions: ['Album'], text: '' })]);

        expect(matchAlbum(retail, 'Anthrax', 'Stomp 442', ['CD', 'Promo', 'Smplr'])).toEqual([]);
        expect(matchAlbum(retail, 'Anthrax', 'Stomp 442', ['CD', 'Sampler', 'Promo'])).toEqual([]);
        expect(matchAlbum(retail, 'Anthrax', 'Stomp 442', ['CD', 'Album']).map(i => i._id)).toEqual(['1']);
    });

    it('still matches a promo hit to a promo copy you own', () => {
        const promo = buildOwnedIndex([item('2', 2, 'Anthrax', 'Stomp 442', { name: 'CD', descriptions: ['Promo', 'Sampler'], text: '' })]);

        expect(matchAlbum(promo, 'Anthrax', 'Stomp 442', ['CD', 'Promo', 'Smplr']).map(i => i._id)).toEqual(['2']);
    });

    it('keeps promo tags out of a master that also has retail pressings, and in one of nothing but promos', () => {
        expect(masterFormatTags([['Vinyl', 'LP', 'Album'], ['CD', 'Album', 'Promo']])).toEqual(['Vinyl', 'LP', 'Album', 'CD']);
        expect(masterFormatTags([['CD', 'Sampler', 'Promo'], ['CD', 'Promo']])).toEqual(['CD', 'Sampler', 'Promo']);
        expect(masterFormatTags([])).toEqual([]);
    });
});

describe('ownership by Discogs master', () => {
    const copy = item('9', 12135714, 'Bolt Thrower', 'Realm Of Chaos');
    copy.album.masterId = 73592;
    const index = buildOwnedIndex([copy]);
    const master: DiscogsResult = { id: 73592, type: 'master', title: 'Realm Of Chaos (Slaves To Darkness)', thumb: '', year: '1989', format: ['Vinyl', 'LP'] };

    it('finds a copy whose pressing is titled differently from the master', () => {
        expect(ownershipOfResult(index, master, 'Bolt Thrower')).toEqual({ kind: 'album', count: 1 });
        expect(ownershipOfResult(index, { ...master, id: 1 }, 'Bolt Thrower')).toBeNull();
        expect(ownershipOfResult(index, { ...master, type: 'release', id: 5, master_id: 73592 }, 'Bolt Thrower')).toEqual({ kind: 'other', count: 1 });
    });

    it('does not let the format tags overrule the master', () => {
        expect(matchAlbum(index, 'Bolt Thrower', 'x', ['7"'], 73592)).toEqual([copy]);
    });

    it('counts a copy once when both the master and the title match, and never matches on no master', () => {
        expect(matchAlbum(index, 'Bolt Thrower', 'Realm Of Chaos', [], 73592)).toEqual([copy]);
        expect(matchRelease(index, 12135714, 'Bolt Thrower', 'Realm Of Chaos', [], 73592)).toEqual({ exact: [copy], others: [] });
        expect(matchAlbum(index, 'Bolt Thrower', 'x', [], 0)).toEqual([]);
    });
});
