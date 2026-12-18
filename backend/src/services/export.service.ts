import { Types } from 'mongoose';
import CollectionItem from '../models/CollectionItem';
import { IAlbum } from '../models/Album';
import { loadCustomFieldsWithUuids } from './customFields.service';
import { formatCustomFieldHeader } from '../utils/customFields.utils';
import { localCoverToDataUri } from '../utils/cover.utils';
import { mergeAlbumOverrides, toPlainAlbum } from '../utils/albumOverrides.utils';

// Headers are kept compatible with the import parser so an export can be
// re-imported as-is (see normalizeHeader in import.service).
const BASE_HEADERS = [
    'Artist',
    'Album',
    'Format',
    'Year',
    'Release ID',
    'Catalog Number',
    'Label',
    'Genres',
    'Discogs Genres',
    'Value',
    'Tracklist',
    'Manual',
    'Media Condition',
    'Sleeve Condition',
    'Added At',
    'Cover Base64'
];

function escapeCsvValue(value: unknown): string {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function toCsvLine(values: unknown[]): string {
    return values.map(escapeCsvValue).join(',');
}

/**
 * Build a CSV backup of a user's collection.
 * Custom field values are appended as extra columns named after the field.
 * Newer headers also carry the field's hidden uuid, so an import restores the
 * values even when the field has been renamed since the export. Unknown custom
 * fields are ignored by the importer.
 */
export async function buildCollectionCsv(userId: Types.ObjectId | string): Promise<string> {
    const [items, customFields] = await Promise.all([
        CollectionItem.find({ user: userId })
            .populate<{ album: IAlbum }>('album')
            .sort({ addedAt: -1 })
            .exec(),
        loadCustomFieldsWithUuids(userId)
    ]);

    const headers = [...BASE_HEADERS, ...customFields.map(f => formatCustomFieldHeader(f.name, f.uuid))];
    const lines = [toCsvLine(headers)];

    for (const item of items) {
        if (!item.album) continue;
        // A Discogs album can carry the user's local edits; export what they see.
        const album = mergeAlbumOverrides(toPlainAlbum(item.album), item.albumOverrides);

        // Discogs release ids are on the album; manual entries have none.
        const catalogNumber = album.labels?.find(l => l.catno)?.catno || '';
        const labelName = album.labels?.[0]?.name || '';

        // Only locally uploaded covers are embedded: fetching every remote
        // Discogs image during an export would be slow and rate-limited.
        const cover = await localCoverToDataUri(album.cover_image);

        const values: unknown[] = [
            album.artist,
            album.title,
            item.format?.name || '',
            album.year || '',
            album.discogsId || '',
            catalogNumber,
            labelName,
            album.styles?.join(', ') || '',
            album.genres?.join(', ') || '',
            item.manualValue ?? '',
            album.tracklist?.length ? JSON.stringify(album.tracklist) : '',
            album.isManual ? 'true' : 'false',
            item.mediaCondition || '',
            item.sleeveCondition || '',
            item.addedAt ? item.addedAt.toISOString() : '',
            cover || ''
        ];

        for (const field of customFields) {
            // Values are stored keyed by definition id, not by name.
            values.push(item.customFields?.get(String(field._id)) || '');
        }

        lines.push(toCsvLine(values));
    }

    return lines.join('\n');
}

export const csvExportService = {
    buildCollectionCsv
};
