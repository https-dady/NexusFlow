import { Router } from 'express';
import authRoutes from './auth.routes.js';
import usersRoutes from './users.routes.js';
import devicesRoutes from './devices.routes.js';
import telemetryRoutes from './telemetry.routes.js';
import rulesRoutes from './rules.routes.js';
import alertsRoutes from './alerts.routes.js';
import notificationsRoutes from './notifications.routes.js';
import dashboardRoutes, { analyticsRouter } from './analytics.routes.js';
import simulatorRoutes from './simulator.routes.js';
import settingsRoutes from './settings.routes.js';
import logsRoutes from './logs.routes.js';
import reportsRoutes from './reports.routes.js';
import systemRoutes from './system.routes.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/devices', devicesRoutes);
router.use('/telemetry', telemetryRoutes);
router.use('/rules', rulesRoutes);
router.use('/alerts', alertsRoutes);
router.use('/notifications', notificationsRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/analytics', analyticsRouter);
router.use('/simulator', simulatorRoutes);
router.use('/settings', settingsRoutes);
router.use('/logs', logsRoutes);
router.use('/reports', reportsRoutes);
router.use('/system', systemRoutes);

export default router;
