import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User';
import { generateToken } from '../utils/token.utils';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { logger } from '../config/logger.config';
import { isLocalAuthEnabled, isSignupEnabled } from '../config/auth.config';
import { isOIDCEnabled } from '../config/oidc.config';
import { audit, auditUser } from '../services/audit.service';

// Compared against when no account is found, so a login attempt costs the same bcrypt
// time either way and an unknown identifier can't be told apart from a wrong password
// by timing (black-box D). The hash itself matches no real password.
const TIMING_EQUALIZER_HASH = '$2b$10$shGZnk9rD6KfBlnWCVL0TurkVvrgSThtEAjiyq03vZm8RPcJjZwmy';

export function getAuthConfig(_req: Request, res: Response): void {
    res.json({
        localAuthEnabled: isLocalAuthEnabled(),
        signupEnabled: isSignupEnabled(),
        oidcEnabled: isOIDCEnabled(),
        oidcProviderName: process.env.OIDC_PROVIDER_NAME || 'SSO'
    });
}

export async function signupUser(req: Request, res: Response) {
    try {
        if (!isLocalAuthEnabled()) {
            audit(req, { action: 'signup', outcome: 'failure', reason: 'local_auth_disabled' });
            res.status(403).json({ message: "Local authentication is disabled on this server." });
            return;
        }
        if (!isSignupEnabled()) {
            audit(req, { action: 'signup', outcome: 'failure', reason: 'signup_disabled' });
            res.status(403).json({ message: "Signup is disabled on this server." });
            return;
        }
        const { username, email, password, createdAt } = req.body;
        const existingUser = await User.findOne({ $or: [{ email }, { username }] });
        if (existingUser) {
            audit(req, { action: 'signup', outcome: 'failure', reason: 'user_exists' });
            res.json({ message: "User already exists" });
            return;
        }
        const newUser = new User({ username, email, password, createdAt })
        const token = generateToken(newUser.id, newUser.tokenVersion);
        res.cookie('jwt', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: 'lax'
        });
        await newUser.save();
        audit(req, { action: 'signup', outcome: 'success', actor: auditUser(newUser) });
        res.status(201).json({
            message: "User created successfully.",
            success: true,
            newUser: {
                _id: newUser._id,
                username: newUser.username,
                email: newUser.email,
                displayName: newUser.displayName,
                isAdmin: newUser.isAdmin,
                createdAt: newUser.createdAt,
            },
        })

    } catch (error) {
        logger.error({ err: error }, "Error in createUser controller");
        res.status(500).json({ message: "Internal server error" });
    }
}

export async function loginUser(req: Request, res: Response) {
    try {
        if (!isLocalAuthEnabled()) {
            audit(req, { action: 'login', outcome: 'failure', reason: 'local_auth_disabled' });
            res.status(403).json({ message: "Local authentication is disabled on this server." });
            return;
        }
        const { identifier, password } = req.body;
        if (!identifier || !password || typeof identifier !== 'string' || typeof password !== 'string') {
            res.status(400).json({ message: 'All fields are required' });
            return;
        }

        const user = await User.findOne({
            $or: [{ email: identifier }, { username: identifier }],
        });
        // Accounts managed by an external IdP (OIDC) cannot sign in with a local password,
        // even if a legacy hash survived from before OIDC linking cleared it.
        const isLocalUser = user !== null && (user.authProvider ?? 'local') === 'local';
        // Always run a bcrypt compare, even for an unknown identifier or an OIDC-only account
        // (black-box D), and never let bcrypt see a non-string password (black-box F already ruled out above).
        const passwordMatches = isLocalUser
            ? await user.comparePassword(password)
            : await bcrypt.compare(password, TIMING_EQUALIZER_HASH);
        if (!isLocalUser || !passwordMatches) {
            // The identifier is not logged: people sometimes type a password into that box.
            const reason = !user
                ? 'unknown_user'
                : !isLocalUser
                    ? 'oidc_only_account'
                    : 'wrong_password';
            audit(req, {
                action: 'login',
                outcome: 'failure',
                reason,
                target: user ? auditUser(user) : undefined,
            });
            res.status(401).json({ message: "Invalid credentials" });
            return;
        }

        const token = generateToken(user.id.toString(), user.tokenVersion);

        user.lastLogin = new Date();
        await user.save();
        audit(req, { action: 'login', outcome: 'success', actor: auditUser(user) });

        res.cookie('jwt', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: 'lax',
            path: "/",
            maxAge: 15 * 24 * 60 * 60 * 1000
        });

        res.status(200).json({
            _id: user._id,
            username: user.username,
            email: user.email,
            isAdmin: user.isAdmin,
        });

    } catch (error) {
        logger.error({ err: error }, "Error in loginUser controller");
        res.status(500).json({ message: "Internal server error" });
    }
}

export async function logoutUser(req: Request, res: Response) {
    try {
        res.cookie('jwt', '', {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: 'lax',
            expires: new Date(0)
        });
        res.status(200).json({ message: "User logged out successfully." });
    } catch (error) {
        logger.error({ err: error }, "Error in logoutUser controller");
        res.status(500).json({ message: "Internal server error" });
    }
}

export async function userVerification(req: Request, res: Response) {
    try {
        const token = req.cookies.jwt;
        if (!token) {
            res.json({ status: false, message: "No token" });
            return;
        }

        if (!process.env.JWT_SECRET) {
            throw new Error("JWT_SECRET is not defined.");
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET) as JwtPayload;
        const user = await User.findById(decoded.id).select("-password");

        if (user && (decoded.v ?? 0) !== user.tokenVersion) {
            res.json({ status: false, message: "Session expired" });
            return;
        }

        if (user) {
            res.json({
                status: true,
                user: user.username,
                userId: user._id,
                email: user.email,
                displayName: user.displayName || '',
                isAdmin: user.isAdmin
            });
            return;
        } else {
            res.json({ status: false, message: "User not found" });
            return;
        }

    } catch {
        res.json({ status: false, message: "Invalid token" });
        return;
    }
}