import { Router } from 'express';
import { Role } from '@prisma/client';
import { vnpayController } from '../controllers/vnpay.controller.js';
import { checkRole, verifyToken } from '../middlewares/auth.middleware.js';
import { vnpayIpnRateLimiter } from '../middlewares/rate-limit.middleware.js';
import { validateBody } from '../middlewares/validate.middleware.js';
import { vnpayReturnBodySchema } from '../validators/vnpay.validator.js';

const router = Router();

router.get('/vnpay/ipn', vnpayIpnRateLimiter, vnpayController.handleIpn);
router.post(
  '/vnpay/return',
  verifyToken,
  checkRole([Role.CUSTOMER]),
  validateBody(vnpayReturnBodySchema),
  vnpayController.verifyReturn,
);

export default router;
