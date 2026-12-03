import jwt from 'jsonwebtoken';

/**
 * `tokenVersion` is the User document's version at signing time; protectRoute rejects a
 * token whose version doesn't match the account's current one, so a password change
 * invalidates every session already issued (A-6).
 */
export const generateToken = (userId: string, tokenVersion: number) => {
    if (!process.env.JWT_SECRET) {
        throw new Error("JWT_SECRET is not defined in the environment variables.");
    }

    return jwt.sign({ id: userId, v: tokenVersion }, process.env.JWT_SECRET, {
        expiresIn: '15d'
    });

};