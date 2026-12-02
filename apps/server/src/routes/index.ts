import { Router } from 'express';
import { Role } from '@prisma/client';
import healthRouter from './health.route.js';
import authRouter from './auth.route.js';
import roomRouter from './room.route.js';
import amenityRouter from './amenity.route.js';
import adminRouter from './admin.route.js';
import meRouter from './me.route.js';
import bookingRouter from './booking.route.js';
import siteConfigRouter from './site-config.route.js';
import paymentRouter from './payment.route.js';
import vnpaySandboxRouter from './vnpay-sandbox.route.js';
import { ENV } from '../config/env.config.js';
import { verifyToken, checkRole } from '../middlewares/auth.middleware.js';

const apiRouter = Router();

// Gắn các feature routes tại đây
apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/rooms', roomRouter);
apiRouter.use('/amenities', amenityRouter);
apiRouter.use('/site-config', siteConfigRouter);
apiRouter.use('/payments', paymentRouter);

if (ENV.VNPAY?.enableMock && ENV.NODE_ENV !== 'production') {
  apiRouter.use('/dev/vnpay-sandbox', vnpaySandboxRouter);
}

// Protected routes
apiRouter.use('/admin', verifyToken, checkRole([Role.ADMIN]), adminRouter);
apiRouter.use('/me', verifyToken, meRouter);
apiRouter.use('/bookings', verifyToken, checkRole([Role.CUSTOMER]), bookingRouter);

export default apiRouter;
