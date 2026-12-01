import { Router } from 'express';
import authRoutes from './auth.routes.js';
import companyRoutes from './company.routes.js';
import userRoutes from './user.routes.js';
import branchRoutes from './branch.routes.js';
import customerRoutes from './customer.routes.js';
import shipmentRoutes from './shipment.routes.js';
import trackingRoutes from './tracking.routes.js';
import warehouseRoutes from './warehouse.routes.js';
import deliveryAgentRoutes from './deliveryAgent.routes.js';
import vehicleRoutes from './vehicle.routes.js';
import analyticsRoutes from './analytics.routes.js';
import { getHealth } from '../controllers/health.controller.js';

const router = Router();

router.get('/health', getHealth);
router.use('/auth', authRoutes);
router.use('/companies', companyRoutes);
router.use('/users', userRoutes);
router.use('/branches', branchRoutes);
router.use('/customers', customerRoutes);
router.use('/shipments', shipmentRoutes);
router.use('/tracking', trackingRoutes);
router.use('/warehouses', warehouseRoutes);
router.use('/delivery-agents', deliveryAgentRoutes);
router.use('/vehicles', vehicleRoutes);
router.use('/analytics', analyticsRoutes);

export default router;
