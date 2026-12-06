import { Request, Response } from 'express';
import { logger } from '../config/logger.config';
import { DiscogsCheckError } from '../services/discogsSync.service';
import { handleDiscogsError } from '../utils/discogs.utils';
import { getPriceCheck, startPriceCheck } from '../services/wantlistPrices.service';
import { addWant, connectionOf, getWantStatus, listWants, removeWant } from '../services/wantlist.service';

const positiveInteger = (value: unknown): number | null => {
    const id = typeof value === 'number' ? value : typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
    return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/**
 * The user's wantlist, whether it can be read from Discogs, and the progress of their price check:
 * `{ wants, connection, priceCheck }` (`priceCheck` is null when none ran since the server started).
 */
export async function getWantlist(req: Request, res: Response) {
    try {
        if (!req.user) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }
        res.status(200).json({ wants: await listWants(req.user._id), connection: connectionOf(req.user), priceCheck: getPriceCheck(req.user._id) });
    } catch (error) {
        logger.error({ err: error }, 'Error in getWantlist');
        res.status(500).json({ message: 'Internal server error' });
    }
}

/** Whether a release is on the wantlist: `{ want: { _id, origin } | null }`. 400 for an id that isn't a positive integer. */
export async function getWantStatusOfRelease(req: Request, res: Response) {
    try {
        if (!req.user) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }
        const releaseId = positiveInteger(req.params.releaseId);
        if (releaseId === null) {
            res.status(400).json({ message: "The 'releaseId' parameter must be a positive integer." });
            return;
        }
        res.status(200).json({ want: await getWantStatus(req.user._id, releaseId) });
    } catch (error) {
        logger.error({ err: error }, 'Error in getWantStatusOfRelease');
        res.status(500).json({ message: 'Internal server error' });
    }
}

/**
 * Put `{ releaseId }` on the wantlist, kept only in Musivault. 201 with `{ want }` when added, 200 when it was
 * already there; 400 for a bad id; Discogs errors (such as 404) are passed on.
 */
export async function addToWantlist(req: Request, res: Response) {
    if (!req.user) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
    }
    const releaseId = positiveInteger(req.body?.releaseId);
    if (releaseId === null) {
        res.status(400).json({ message: "The 'releaseId' must be a positive integer." });
        return;
    }
    try {
        const { want, created } = await addWant(req.user._id, releaseId);
        res.status(created ? 201 : 200).json({ want });
    } catch (error) {
        handleDiscogsError(error, res, `adding release ${releaseId} to the wantlist`);
    }
}

/** Remove a want kept only in Musivault. 204 when removed, 404 when it isn't the user's, 409 for one copied from Discogs. */
export async function removeFromWantlist(req: Request, res: Response) {
    try {
        if (!req.user) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }
        const outcome = await removeWant(req.user._id, req.params.id);
        if (outcome === 'removed') res.status(204).end();
        else if (outcome === 'notFound') res.status(404).json({ message: 'Not found' });
        else res.status(409).json({ code: 'fromDiscogs', message: 'This want comes from your Discogs wantlist: remove it there.' });
    } catch (error) {
        logger.error({ err: error }, 'Error in removeFromWantlist');
        res.status(500).json({ message: 'Internal server error' });
    }
}

/**
 * Start checking the copies for sale and the lowest price of every want, in the background. Replies 202 with
 * `{ priceCheck }`; poll `getWantlist` for progress. 409 when the token needs reconnecting; 400 when the
 * server has no Discogs credentials.
 */
export async function startWantlistPriceCheck(req: Request, res: Response) {
    try {
        if (!req.user) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }
        const { state } = await startPriceCheck(req.user._id);
        res.status(202).json({ priceCheck: state });
    } catch (error) {
        if (error instanceof DiscogsCheckError) {
            res.status(error.code === 'unavailable' ? 400 : 409).json({ code: error.code, message: error.message });
            return;
        }
        logger.error({ err: error }, 'Error in startWantlistPriceCheck');
        res.status(500).json({ message: 'Internal server error' });
    }
}
