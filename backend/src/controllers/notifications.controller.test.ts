import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Request, Response } from 'express';
import mongoose from 'mongoose';

const { service } = vi.hoisted(() => ({
  service: {
    listUnreadNotifications: vi.fn(),
    countUnreadNotifications: vi.fn(),
    dismissNotification: vi.fn(),
    dismissAllNotifications: vi.fn(),
  },
}));

vi.mock('../config/logger.config', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../services/notifications.service', () => service);

import {
  dismissAllUserNotifications,
  dismissUserNotification,
  getNotificationCount,
  getNotifications,
} from './notifications.controller';

const makeRes = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() }) as unknown as Response;

describe('notifications.controller', () => {
  const userId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists unread notifications and rejects an invalid itemId query', async () => {
    const resBad = makeRes();
    await getNotifications({ user: { _id: userId }, query: { itemId: 'not-an-id' } } as unknown as Request, resBad);
    expect(resBad.status).toHaveBeenCalledWith(400);

    const itemId = new mongoose.Types.ObjectId();
    service.listUnreadNotifications.mockResolvedValue([{ _id: 'n1' }]);
    const resOk = makeRes();
    await getNotifications({ user: { _id: userId }, query: { itemId: itemId.toString() } } as unknown as Request, resOk);
    expect(resOk.status).toHaveBeenCalledWith(200);
    expect(service.listUnreadNotifications).toHaveBeenCalledWith(userId, expect.any(mongoose.Types.ObjectId));
  });

  it('returns the unread notification count', async () => {
    service.countUnreadNotifications.mockResolvedValue(4);
    const res = makeRes();

    await getNotificationCount({ user: { _id: userId } } as unknown as Request, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ count: 4 });
  });

  it('validates notificationId, passes disableItemChecks, and returns 404 when not found', async () => {
    const resBad = makeRes();
    await dismissUserNotification({ user: { _id: userId }, params: { notificationId: 'bad' }, body: {} } as unknown as Request, resBad);
    expect(resBad.status).toHaveBeenCalledWith(400);

    const validId = new mongoose.Types.ObjectId().toString();
    service.dismissNotification.mockResolvedValue(false);
    const resMissing = makeRes();
    await dismissUserNotification(
      { user: { _id: userId }, params: { notificationId: validId }, body: { disableItemChecks: true } } as unknown as Request,
      resMissing
    );
    expect(resMissing.status).toHaveBeenCalledWith(404);
    expect(service.dismissNotification).toHaveBeenCalledWith(userId, validId, { disableItemChecks: true });

    service.dismissNotification.mockResolvedValue(true);
    const resOk = makeRes();
    await dismissUserNotification(
      { user: { _id: userId }, params: { notificationId: validId }, body: {} } as unknown as Request,
      resOk
    );
    expect(resOk.status).toHaveBeenCalledWith(200);
    expect(resOk.json).toHaveBeenCalledWith({ dismissed: true });
  });

  it('dismisses all unread notifications for the user', async () => {
    service.dismissAllNotifications.mockResolvedValue(2);
    const res = makeRes();

    await dismissAllUserNotifications({ user: { _id: userId } } as unknown as Request, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ dismissed: 2 });
  });
});
