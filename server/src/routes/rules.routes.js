import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import {
  createRuleSchema,
  rulesQuerySchema,
  toggleRuleSchema,
  updateRuleSchema,
} from '../validation/schemas.js';
import {
  archiveRule,
  createRule,
  duplicateRule,
  getRule,
  listRules,
  ruleOptions,
  testRule,
  toggleRule,
  updateRule,
} from '../modules/rules/rules.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/options',
  authorize(PERMISSIONS.RULES_READ),
  asyncHandler(async (_req, res) => res.json(await ruleOptions()))
);

router.get(
  '/',
  authorize(PERMISSIONS.RULES_READ),
  validate({ query: rulesQuerySchema }),
  asyncHandler(async (req, res) => res.json(await listRules(req.query)))
);

router.post(
  '/',
  authorize(PERMISSIONS.RULES_WRITE),
  validate({ body: createRuleSchema }),
  asyncHandler(async (req, res) => {
    const rule = await createRule(req.body, req.user, req);
    res.status(201).json({ rule });
  })
);

router.get(
  '/:id/test',
  authorize(PERMISSIONS.RULES_READ),
  asyncHandler(async (req, res) => res.json(await testRule(req.params.id)))
);

router.get(
  '/:id',
  authorize(PERMISSIONS.RULES_READ),
  asyncHandler(async (req, res) => res.json({ rule: await getRule(req.params.id) }))
);

router.patch(
  '/:id',
  authorize(PERMISSIONS.RULES_WRITE),
  validate({ body: updateRuleSchema }),
  asyncHandler(async (req, res) => {
    const rule = await updateRule(req.params.id, req.body, req.user, req);
    res.json({ rule });
  })
);

router.patch(
  '/:id/toggle',
  authorize(PERMISSIONS.RULES_WRITE),
  validate({ body: toggleRuleSchema }),
  asyncHandler(async (req, res) => {
    const rule = await toggleRule(req.params.id, req.body.enabled, req.user, req);
    res.json({ rule });
  })
);

router.post(
  '/:id/duplicate',
  authorize(PERMISSIONS.RULES_WRITE),
  asyncHandler(async (req, res) => {
    const rule = await duplicateRule(req.params.id, req.user, req);
    res.status(201).json({ rule });
  })
);

router.delete(
  '/:id',
  authorize(PERMISSIONS.RULES_ARCHIVE),
  asyncHandler(async (req, res) => {
    res.json(await archiveRule(req.params.id, req.user, req));
  })
);

export default router;
