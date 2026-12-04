import { Request, Response } from 'express';
import axios from 'axios';
import { logger } from '../config/logger.config';
import { DiscogsCheckError } from '../services/discogsSync.service';
import { connectionOf, listWants, refreshWantlist } from '../services/wantlist.service';

/** The user's wantlist, and whether they can copy it from Discogs: `{ wants, connection }`. */
export async function getWantlist(req: Request, res: Response) {
    try {
        if (!req.user) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }
        res.status(200).json({ wants: await listWants(req.user._id), connection: connectionOf(req.user) });
    } catch (error) {
        logger.error({ err: error }, 'Error in getWantlist');
        res.status(500).json({ message: 'Internal server error' });
    }
}

/**
 * Copy the user's Discogs wantlist into Musivault and reply with `{ added, updated, total }`. The request
 * lasts as long as the reading does (one Discogs call per 100 wants).
 * 400 when no account is connected; 409 when the token needs reconnecting or another Discogs job is running;
 * 502 when Discogs fails.
 */
export async function refreshWantlistFromDiscogs(req: Request, res: Response) {
    try {
        if (!req.user) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }
        res.status(200).json(await refreshWantlist(req.user._id));
    } catch (error) {
        if (error instanceof DiscogsCheckError) {
            res.status(error.code === 'notConnected' ? 400 : 409).json({ code: error.code, message: error.message });
            return;
        }
        if (axios.isAxiosError(error) && error.response?.status === 401) {
            res.status(409).json({ code: 'needsReconnect', message: 'Discogs no longer accepts the stored token.' });
            return;
        }
        logger.error({ err: error }, 'Error in refreshWantlistFromDiscogs');
        res.status(502).json({ message: 'Could not read the wantlist from Discogs' });
    }
}
