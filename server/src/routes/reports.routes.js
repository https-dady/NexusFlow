import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { reportQuerySchema, reportTypes } from '../validation/schemas.js';
import { buildReport, reportCatalog, reportPreview } from '../modules/reports/reports.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/catalog',
  authorize(PERMISSIONS.REPORTS_EXPORT),
  asyncHandler(async (_req, res) => res.json({ data: await reportCatalog() }))
);

router.get(
  '/preview/:type',
  authorize(PERMISSIONS.REPORTS_EXPORT),
  validate({ query: reportQuerySchema }),
  asyncHandler(async (req, res) => {
    res.json(await reportPreview(req.params.type, req.query, req.user));
  })
);

router.get(
  '/:type',
  authorize(PERMISSIONS.REPORTS_EXPORT),
  validate({ query: reportQuerySchema }),
  asyncHandler(async (req, res) => {
    if (!reportTypes.includes(req.params.type)) {
      return res.status(400).json({
        error: { code: 'BAD_REQUEST', message: `Unknown report type "${req.params.type}".` },
      });
    }
    const report = await buildReport(req.params.type, req.query, req.user, req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
    res.setHeader('X-Report-Rows', String(report.rows.length));
    if (report.meta?.truncated) res.setHeader('X-Report-Truncated', 'true');
    return res.send(`\uFEFF${report.csv}`);
  })
);

export default router;
