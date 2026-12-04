import express from 'express';
import protectRoute from '../middlewares/protectRoute.middleware';
import { addToWantlist, getWantlist, getWantStatusOfRelease, refreshWantlistFromDiscogs, removeFromWantlist, startWantlistPriceCheck } from '../controllers/wantlist.controller';

const router = express.Router();

router.get('/', protectRoute, getWantlist);
router.post('/refresh', protectRoute, refreshWantlistFromDiscogs);
router.post('/prices/refresh', protectRoute, startWantlistPriceCheck);
router.get('/status/:releaseId', protectRoute, getWantStatusOfRelease);
router.post('/', protectRoute, addToWantlist);
router.delete('/:id', protectRoute, removeFromWantlist);

export default router;
