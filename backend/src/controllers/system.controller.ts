import { Request, Response } from 'express';
import { VERSION, NODE_ENV, IMAGE_TAG, getBuildInfo } from '../config/version.config';

export const getVersionInfo = async (req: Request, res: Response) => {
    const { commitSha, commitDate, dirty } = await getBuildInfo();
    res.status(200).json({
        version: VERSION,
        channel: IMAGE_TAG,
        commitSha,
        commitDate,
        dirty,
        environment: NODE_ENV
    });
};

export const getHealth = (req: Request, res: Response) => {
    res.status(200).json({
        status: 'ok',
        version: VERSION,
        timestamp: new Date().toISOString()
    });
};
