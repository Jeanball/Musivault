import express from 'express';
import protectRoute from '../middlewares/protectRoute.middleware';
import { getWantlist, refreshWantlistFromDiscogs } from '../controllers/wantlist.controller';

const router = express.Router();

router.get('/', protectRoute, getWantlist);
router.post('/refresh', protectRoute, refreshWantlistFromDiscogs);

export default router;
