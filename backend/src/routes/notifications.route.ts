import express from 'express';
import protectRoute from '../middlewares/protectRoute.middleware';
import {
  dismissAllUserNotifications,
  dismissUserNotification,
  getNotificationCount,
  getNotifications,
} from '../controllers/notifications.controller';

const router = express.Router();

router.get('/', protectRoute, getNotifications);
router.get('/count', protectRoute, getNotificationCount);
router.post('/dismiss-all', protectRoute, dismissAllUserNotifications);
router.post('/:notificationId/dismiss', protectRoute, dismissUserNotification);

export default router;
