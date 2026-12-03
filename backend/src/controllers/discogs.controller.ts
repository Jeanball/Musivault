/**
 * Discogs Controller
 * Thin HTTP handlers that delegate to discogs.service
 */

import { Request, Response } from 'express';
import * as discogsService from '../services/discogs.service';
import { handleDiscogsError } from '../utils/discogs.utils';

/**
 * A Discogs id as a plain positive integer, or null when it isn't one. Every id below
 * reaches `api.discogs.com` as a path segment with the server's own credentials, so
 * anything else (an encoded path, an operator, a non-numeric string) must be rejected
 * here rather than forwarded (A-19).
 */
function positiveIntegerId(value: string): number | null {
    // Digits only: Number() would otherwise also accept hex (0x10), exponential
    // notation, leading/trailing whitespace and signs.
    return /^[1-9]\d*$/.test(value) ? Number(value) : null;
}

/**
 * Search for albums (masters + orphan releases)
 * GET /api/discogs/search?q=query
 */
export async function searchAlbums(req: Request, res: Response) {
    const { q } = req.query;

    if (!q) {
        res.status(400).json({ message: "Missing search parameter 'q'." });
        return;
    }

    try {
        const results = await discogsService.searchAlbums(String(q));
        res.status(200).json(results);
    } catch (error) {
        handleDiscogsError(error, res, 'searching albums on Discogs');
    }
}

/**
 * Search for artists
 * GET /api/discogs/search/artists?q=query
 */
export async function searchArtists(req: Request, res: Response) {
    const { q } = req.query;

    if (!q) {
        res.status(400).json({ message: "Missing search parameter 'q'." });
        return;
    }

    try {
        const results = await discogsService.searchArtists(String(q));
        res.status(200).json(results);
    } catch (error) {
        handleDiscogsError(error, res, 'searching artists on Discogs');
    }
}

/**
 * Search by barcode (UPC/EAN)
 * GET /api/discogs/search/barcode?barcode=123456789
 */
export async function searchByBarcode(req: Request, res: Response) {
    const { barcode } = req.query;

    if (!barcode || typeof barcode !== 'string') {
        res.status(400).json({ message: "The 'barcode' query parameter is required." });
        return;
    }

    try {
        const results = await discogsService.searchByBarcode(barcode);
        res.status(200).json(results);
    } catch (error) {
        handleDiscogsError(error, res, 'searching Discogs by barcode');
    }
}

/**
 * Get artist releases/discography
 * GET /api/discogs/artist/:artistId/releases
 */
export async function getArtistReleases(req: Request, res: Response) {
    const { artistId } = req.params;
    const { sort = 'year', order = 'desc' } = req.query;

    if (positiveIntegerId(artistId) === null) {
        res.status(400).json({ message: "The 'artistId' parameter must be a positive integer." });
        return;
    }

    try {
        const result = await discogsService.getArtistReleases(artistId, String(sort), String(order));
        res.status(200).json(result);
    } catch (error) {
        handleDiscogsError(error, res, `fetching albums for artist ${artistId}`);
    }
}

/**
 * Get release details
 * GET /api/discogs/release/:releaseId
 */
export async function getReleaseDetails(req: Request, res: Response) {
    const { releaseId } = req.params;

    if (positiveIntegerId(releaseId) === null) {
        res.status(400).json({ message: "The 'releaseId' parameter must be a positive integer." });
        return;
    }

    try {
        const result = await discogsService.getReleaseDetails(releaseId);
        res.status(200).json(result);
    } catch (error) {
        handleDiscogsError(error, res, 'fetching release details from Discogs');
    }
}

/**
 * Get marketplace price suggestions for a release
 * GET /api/discogs/release/:releaseId/price
 * Answers 200 with null when no price is available, so the UI can simply hide
 * the block instead of treating a missing price as an error.
 */
export async function getReleasePrice(req: Request, res: Response) {
    const releaseId = Number(req.params.releaseId);

    if (!Number.isInteger(releaseId) || releaseId <= 0) {
        res.status(400).json({ message: "The 'releaseId' parameter must be a positive integer." });
        return;
    }

    try {
        const stats = await discogsService.getMarketplaceStats(releaseId);
        res.status(200).json(stats);
    } catch (error) {
        handleDiscogsError(error, res, `fetching price suggestions for release ${releaseId}`);
    }
}

/**
 * Get label info (official website, profile, Discogs page)
 * GET /api/discogs/label?id=<discogsId> or GET /api/discogs/label?name=<label name>
 */
export async function getLabelInfo(req: Request, res: Response) {
    const { id, name } = req.query;

    if (!id && !name) {
        res.status(400).json({ message: "Either the 'id' or the 'name' query parameter is required." });
        return;
    }
    if (id && positiveIntegerId(String(id)) === null) {
        res.status(400).json({ message: "The 'id' parameter must be a positive integer." });
        return;
    }

    try {
        const result = id
            ? await discogsService.getLabelDetails(String(id))
            : await discogsService.getLabelByName(String(name));

        if (!result) {
            res.status(404).json({ message: 'Label not found on Discogs' });
            return;
        }

        res.status(200).json(result);
    } catch (error) {
        handleDiscogsError(error, res, 'fetching label details from Discogs');
    }
}

/**
 * Get master versions with format filtering
 * GET /api/discogs/master/:masterId/versions
 */
export async function getMasterVersions(req: Request, res: Response) {
    const { masterId } = req.params;

    if (positiveIntegerId(masterId) === null) {
        res.status(400).json({ message: "The 'masterId' parameter must be a positive integer." });
        return;
    }

    try {
        const result = await discogsService.getMasterVersions(masterId);
        res.status(200).json(result);
    } catch (error) {
        handleDiscogsError(error, res, `fetching versions for master ${masterId}`);
    }
}

/**
 * Lookup by reference (Discogs ID or Catalog Number)
 * GET /api/discogs/lookup?ref=<value>&type=discogsId|catno
 */
export async function lookupByReference(req: Request, res: Response) {
    const { ref, type } = req.query;

    if (!ref || typeof ref !== 'string') {
        res.status(400).json({ message: "The 'ref' query parameter is required." });
        return;
    }

    const lookupType = type === 'catno' ? 'catno' : 'discogsId';

    if (lookupType === 'discogsId' && positiveIntegerId(ref) === null) {
        res.status(400).json({ message: "The 'ref' parameter must be a positive integer for a discogsId lookup." });
        return;
    }

    try {
        const results = await discogsService.lookupByReference(ref, lookupType);
        res.status(200).json(results);
    } catch (error) {
        handleDiscogsError(error, res, 'looking up Discogs reference');
    }
}
