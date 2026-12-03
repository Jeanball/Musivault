import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Request, Response } from 'express';

vi.mock('../config/logger.config', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../models/User', () => ({ default: { findById: vi.fn() } }));
vi.mock('jsonwebtoken', () => ({ default: { verify: vi.fn() } }));

import jwt from 'jsonwebtoken';
import User from '../models/User';
import protectRoute from './protectRoute.middleware';

const mockRes = () => {
    const res: Partial<Response> = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    return res as Response;
};
const mockReq = (cookie: Record<string, unknown> = { jwt: 'a-token' }) => ({ cookies: cookie } as unknown as Request);
const selectable = (user: Record<string, unknown> | null) => ({ select: vi.fn().mockResolvedValue(user) });

describe('protectRoute: session revocation on password change (A-6)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.JWT_SECRET = 'test-secret';
    });

    it('accepts a token whose version matches the account', async () => {
        vi.mocked(jwt.verify).mockReturnValue({ id: 'u1', v: 2 } as never);
        vi.mocked(User.findById).mockReturnValue(selectable({ _id: 'u1', tokenVersion: 2 }) as never);
        const req = mockReq();
        const next = vi.fn();

        await protectRoute(req, mockRes(), next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(req.user).toMatchObject({ tokenVersion: 2 });
    });

    it('rejects a token signed before the password last changed', async () => {
        vi.mocked(jwt.verify).mockReturnValue({ id: 'u1', v: 0 } as never);
        vi.mocked(User.findById).mockReturnValue(selectable({ _id: 'u1', tokenVersion: 1 }) as never);
        const res = mockRes();
        const next = vi.fn();

        await protectRoute(mockReq(), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(401);
    });

    it('accepts a token with no "v" claim (issued before this change) for an account never since changed', async () => {
        vi.mocked(jwt.verify).mockReturnValue({ id: 'u1' } as never);
        vi.mocked(User.findById).mockReturnValue(selectable({ _id: 'u1', tokenVersion: 0 }) as never);
        const next = vi.fn();

        await protectRoute(mockReq(), mockRes(), next);

        expect(next).toHaveBeenCalledTimes(1);
    });
});
