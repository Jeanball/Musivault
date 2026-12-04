import { Request, Response, NextFunction } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import User, { IUser } from '../models/User';
import { logger } from '../config/logger.config';

// Augmenting Express's Request needs a namespace; there is no module-syntax form of this.
declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            user?: IUser;
        }
    }
}

const protectRoute = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const token = req.cookies.jwt;
        if (!token) {
            res.status(401).json({ message: "Unauthorized, no token" });
            return;
        }

        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is not defined.");
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET) as JwtPayload;
        if (!decoded) {
            res.status(401).json({ message: "Unauthorized, token failed" });
            return;
        }

        const user = await User.findById(decoded.id).select('-password');
        if (!user) {
            res.status(404).json({ message: "User not found" });
            return;
        }

        // A token signed before the account's password last changed is stale (A-6): an
        // older token has no "v" claim, which only matches an account never changed since.
        if ((decoded.v ?? 0) !== user.tokenVersion) {
            res.status(401).json({ message: "Unauthorized, session expired" });
            return;
        }

        req.user = user;

        next();

    } catch (error) {
        logger.error({ err: error }, "Error in protectRoute middleware");
        res.status(401).json({ message: "Unauthorized, invalid token" });
    }
};

export default protectRoute;
