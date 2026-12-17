import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/Album', () => ({
    default: Object.assign(vi.fn(function (this: Record<string, unknown>, data: Record<string, unknown>) {
        Object.assign(this, data, { _id: 'album-1', save: vi.fn() });
    }), { findOne: vi.fn(async () => null) })
}));
vi.mock('../models/CollectionItem', () => ({
    default: Object.assign(vi.fn(function (this: Record<string, unknown>, data: Record<string, unknown>) {
        Object.assign(this, data, { save: vi.fn() });
    }), { findOne: vi.fn(async () => null) })
}));
vi.mock('../models/CustomFieldDefinition', () => ({ default: { find: vi.fn(async () => []) } }));
vi.mock('../models/ImportLog', () => ({ default: {} }));
vi.mock('../models/User', () => ({ default: {} }));
vi.mock('../utils/cover.utils', () => ({
    saveCoverFromBase64: vi.fn(async () => '/uploads/covers/imported.png'),
    downloadCoverToLocal: vi.fn(async (url: string) => url)
}));
vi.mock('./discogs.service', () => ({
    discogsService: { fetchByReleaseId: vi.fn(), searchByArtistAlbum: vi.fn(), searchByCatalogNumber: vi.fn(), getMarketplaceStats: vi.fn() }
}));

import Album from '../models/Album';
import CollectionItem from '../models/CollectionItem';
import { discogsService } from './discogs.service';
import { saveCoverFromBase64 } from '../utils/cover.utils';
import { chooseFormatName, parseCsvBuffer, processImportRow } from './import.service';

describe('CSV fields', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('parses label, genres, value, tracklist, manual flag and custom columns', async () => {
        const buffer = Buffer.from([
            'Artist,Album,Format,Year,Release ID,Catalog Number,Label,Genres,Discogs Genres,Value,Tracklist,Manual,Media Condition,Sleeve Condition,Added At,Custom Note',
            'Local Band,Live at Home,Cassette,2020,,,Self-released,"Rock, Live",Jazz,12.5,"[{""position"":""A1"",""title"":""Intro"",""duration"":""3:20"",""artist"":""""}]",true,,,2020-01-02T03:04:05.000Z,Signed'
        ].join('\n'));

        const [row] = await parseCsvBuffer(buffer);

        expect(row.format).toBeUndefined();
        expect(row.formatName).toBe('Cassette');
        expect(row.label).toBe('Self-released');
        expect(row.genres).toEqual(['Rock', 'Live']);
        expect(row.discogsGenres).toEqual(['Jazz']);
        expect(row.value).toBe(12.5);
        expect(row.tracklist).toEqual([{ position: 'A1', title: 'Intro', duration: '3:20', artist: '' }]);
        expect(row.manual).toBe(true);
        expect(row.addedAt?.toISOString()).toBe('2020-01-02T03:04:05.000Z');
        expect(row.customFieldColumns).toEqual([{ name: 'custom note', value: 'Signed' }]);
    });

    it('ignores the UTF-8 BOM that exported files start with', async () => {
        const [row] = await parseCsvBuffer(Buffer.from('\uFEFFArtist,Album,Format\nA,T,Vinyl'));

        expect(row.artist).toBe('A');
        expect(row.album).toBe('T');
        expect(row.format).toBe('Vinyl');
    });

    it('rebuilds a manual album and restores known custom fields, ignoring unknown ones', async () => {
        const result = await processImportRow(
            {
                artist: 'Local Band',
                album: 'Live at Home',
                formatName: 'Cassette',
                year: '2020',
                label: 'Self-released',
                genres: ['Rock'],
                discogsGenres: ['Jazz'],
                tracklist: [{ position: 'A1', title: 'Intro', duration: '3:20', artist: '' }],
                value: 12.5,
                manual: true,
                customFieldColumns: [
                    { name: 'custom note', value: 'Signed' },
                    { name: 'field from another instance', value: 'ignored' }
                ]
            },
            'user-1',
            {
                customFieldDefinitions: {
                    byUuid: new Map(),
                    byName: new Map([['custom note', 'field-1']])
                }
            }
        );

        expect(result.success).toBe(true);
        expect(discogsService.fetchByReleaseId).not.toHaveBeenCalled();
        // A manual album is matched and created scoped to the importing user (A-3): title+artist
        // alone must never let one user's import join another user's manual album.
        expect(vi.mocked(Album).findOne).toHaveBeenCalledWith(expect.objectContaining({ isManual: true, user: 'user-1' }));
        expect(vi.mocked(Album)).toHaveBeenCalledWith(expect.objectContaining({
            isManual: true,
            user: 'user-1',
            title: 'Live at Home',
            artist: 'Local Band',
            year: '2020',
            genres: ['Jazz'],
            styles: ['Rock'],
            tracklist: [{ position: 'A1', title: 'Intro', duration: '3:20', artist: '' }],
            labels: [{ name: 'Self-released', catno: '' }]
        }));
        expect(vi.mocked(CollectionItem)).toHaveBeenCalledWith(expect.objectContaining({
            format: expect.objectContaining({ name: 'Cassette' }),
            manualValue: 12.5,
            customFields: { 'field-1': 'Signed' }
        }));
    });

    it('restores custom fields when the row matched a Discogs release', async () => {
        vi.mocked(discogsService.fetchByReleaseId).mockResolvedValue({
            discogsId: 7, title: 'T', artist: 'A', year: '1990', thumb: '', cover_image: '',
            formats: [{ name: 'Vinyl', qty: '1' }]
        });
        vi.mocked(discogsService.getMarketplaceStats).mockResolvedValue(null);

        const result = await processImportRow(
            {
                artist: 'A',
                album: 'T',
                releaseId: '7',
                customFieldColumns: [{ name: 'custom note', value: 'Signed' }]
            },
            'user-1',
            {
                customFieldDefinitions: {
                    byUuid: new Map(),
                    byName: new Map([['custom note', 'field-1']])
                }
            }
        );

        expect(result.success).toBe(true);
        expect(vi.mocked(CollectionItem)).toHaveBeenCalledWith(expect.objectContaining({
            customFields: { 'field-1': 'Signed' }
        }));
    });

    it('finds the field by uuid after it was renamed', async () => {
        const uuid = '2f6c1a5e-9d3b-4f0a-8c7e-123456789abc';
        const buffer = Buffer.from([
            `Artist,Album,Format,Release ID,Old Binder Name [cf:${uuid}]`,
            'A,T,Vinyl,7,Shelf A'
        ].join('\n'));

        const [row] = await parseCsvBuffer(buffer);
        expect(row.customFieldColumns).toEqual([
            { name: 'old binder name', uuid, value: 'Shelf A' }
        ]);

        vi.mocked(discogsService.fetchByReleaseId).mockResolvedValue({
            discogsId: 7, title: 'T', artist: 'A', year: '1990', thumb: '', cover_image: '',
            formats: [{ name: 'Vinyl', qty: '1' }]
        });
        vi.mocked(discogsService.getMarketplaceStats).mockResolvedValue(null);

        const result = await processImportRow(row, 'user-1', {
            customFieldDefinitions: {
                byUuid: new Map([[uuid, 'field-renamed']]),
                byName: new Map([['new binder name', 'field-renamed']])
            }
        });

        expect(result.success).toBe(true);
        expect(vi.mocked(CollectionItem)).toHaveBeenCalledWith(expect.objectContaining({
            customFields: { 'field-renamed': 'Shelf A' }
        }));
    });

    it('falls back to the name when the uuid belongs to another instance', async () => {
        vi.mocked(discogsService.fetchByReleaseId).mockResolvedValue({
            discogsId: 7, title: 'T', artist: 'A', year: '1990', thumb: '', cover_image: '',
            formats: [{ name: 'Vinyl', qty: '1' }]
        });
        vi.mocked(discogsService.getMarketplaceStats).mockResolvedValue(null);

        const result = await processImportRow(
            {
                artist: 'A',
                album: 'T',
                releaseId: '7',
                customFieldColumns: [
                    { name: 'custom note', uuid: 'uuid-from-another-instance', value: 'Signed' }
                ]
            },
            'user-1',
            {
                customFieldDefinitions: {
                    byUuid: new Map(),
                    byName: new Map([['custom note', 'field-1']])
                }
            }
        );

        expect(result.success).toBe(true);
        expect(vi.mocked(CollectionItem)).toHaveBeenCalledWith(expect.objectContaining({
            customFields: { 'field-1': 'Signed' }
        }));
    });

    it('reads the base64 cover column', async () => {
        const buffer = Buffer.from([
            'Artist,Album,Format,Cover Base64',
            'Local Band,Live at Home,Cassette,"data:image/png;base64,QUJD"'
        ].join('\n'));

        const [row] = await parseCsvBuffer(buffer);

        expect(row.coverBase64).toBe('data:image/png;base64,QUJD');
        expect(row.customFieldColumns).toBeUndefined();
    });

    it('restores the cover of a manual album from the exported base64', async () => {
        const dataUri = 'data:image/png;base64,QUJD';

        const result = await processImportRow(
            {
                artist: 'Local Band',
                album: 'Live at Home',
                formatName: 'Cassette',
                manual: true,
                coverBase64: dataUri
            },
            'user-1'
        );

        expect(result.success).toBe(true);
        expect(saveCoverFromBase64).toHaveBeenCalledWith(dataUri);
        const album = vi.mocked(Album).mock.instances[0] as {
            cover_image?: string;
            thumb?: string;
        };
        expect(album.cover_image).toBe('/uploads/covers/imported.png');
        expect(album.thumb).toBe('/uploads/covers/imported.png');
    });

    it('keeps a cover the manual album already has', async () => {
        const existing = {
            _id: 'album-1',
            title: 'Live at Home',
            artist: 'Local Band',
            cover_image: '/uploads/covers/existing.jpg',
            thumb: '/uploads/covers/existing.jpg',
            save: vi.fn()
        };
        vi.mocked(Album.findOne).mockResolvedValueOnce(existing as never);

        const result = await processImportRow(
            {
                artist: 'Local Band',
                album: 'Live at Home',
                formatName: 'Cassette',
                manual: true,
                coverBase64: 'data:image/png;base64,QUJD'
            },
            'user-1'
        );

        expect(result.success).toBe(true);
        expect(saveCoverFromBase64).not.toHaveBeenCalled();
        expect(existing.cover_image).toBe('/uploads/covers/existing.jpg');
    });
    it('tells the searches which format the row names, and nothing when the file has no format column', async () => {
        vi.mocked(discogsService.searchByArtistAlbum).mockResolvedValue(null);
        vi.mocked(discogsService.searchByCatalogNumber).mockResolvedValue(null);

        await processImportRow({ artist: 'Nirvana', album: 'Nevermind', formatName: 'Cassette', catalogNumber: 'GEF 1', year: '1991' }, 'user-1', {});
        await processImportRow({ artist: 'Nirvana', album: 'Nevermind', year: '1991' }, 'user-1', {});
        await processImportRow({ artist: 'Nirvana', album: 'Nevermind' }, 'user-1', { formatName: 'CD' });

        expect(discogsService.searchByCatalogNumber).toHaveBeenCalledWith('GEF 1', 'Nirvana', 'Nevermind', 'Cassette');
        expect(discogsService.searchByArtistAlbum).toHaveBeenNthCalledWith(1, 'Nirvana', 'Nevermind', '1991', 'Cassette');
        expect(discogsService.searchByArtistAlbum).toHaveBeenNthCalledWith(2, 'Nirvana', 'Nevermind', '1991', undefined);
        expect(discogsService.searchByArtistAlbum).toHaveBeenNthCalledWith(3, 'Nirvana', 'Nevermind', undefined, 'CD');
    });
    describe('chooseFormatName', () => {
        const found = (...names: string[]) => ({
            discogsId: 1, title: 'T', artist: 'A', year: '', thumb: '', cover_image: '',
            formats: names.map(name => ({ name, descriptions: [] }))
        });
        const row = (formatName?: string, format?: 'Vinyl' | 'CD') => ({ artist: 'A', album: 'T', formatName, format });

        it.each([
            ['a Cassette row on a cassette release', row('Cassette'), found('Cassette'), 'Cassette'],
            ['a Cassette row on a release Discogs lists otherwise keeps the row\'s word', row('Cassette'), found('Vinyl'), 'Cassette'],
            ['a 7" row is a Vinyl record', row('7"'), found('Vinyl'), 'Vinyl'],
            ['an LP row is Vinyl', row('LP', 'Vinyl'), found('Vinyl'), 'Vinyl'],
            ['a CD row', row('CD', 'CD'), found('CD'), 'CD'],
            ['"Vinyl, 12"" names the release\'s Vinyl', row('Vinyl, 12"', 'Vinyl'), found('Vinyl'), 'Vinyl'],
            ['no format column takes the release\'s', row(), found('CD'), 'CD'],
            ['nothing known is Vinyl', row(), found(), 'Vinyl'],
        ])('%s', (_name, csvRow, release, expected) => {
            expect(chooseFormatName(csvRow, release)).toBe(expected);
        });

        it('lets the caller\'s format win', () => {
            expect(chooseFormatName(row('Cassette'), found('Cassette'), 'CD')).toBe('CD');
        });
    });
});
