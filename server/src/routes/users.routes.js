import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import { inviteUserSchema, updateUserSchema, usersQuerySchema } from '../validation/schemas.js';
import {
  getUser,
  listUsers,
  revokeUserSessions,
  roleMatrix,
  updateUser,
} from '../modules/users/users.service.js';
import { forcePasswordReset, inviteUser, resendInvite } from '../modules/auth/auth.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  authorize(PERMISSIONS.USERS_READ),
  validate({ query: usersQuerySchema }),
  asyncHandler(async (req, res) => {
    res.json(await listUsers(req.query));
  })
);

router.get(
  '/roles/matrix',
  authorize(PERMISSIONS.USERS_READ),
  asyncHandler(async (_req, res) => {
    res.json(await roleMatrix());
  })
);

router.post(
  '/invite',
  authorize(PERMISSIONS.USERS_WRITE),
  validate({ body: inviteUserSchema }),
  asyncHandler(async (req, res) => {
    const result = await inviteUser(req.body, req.user, req);
    res.status(201).json(result);
  })
);

router.get(
  '/:id',
  authorize(PERMISSIONS.USERS_READ),
  asyncHandler(async (req, res) => {
    res.json({ user: await getUser(req.params.id) });
  })
);

router.patch(
  '/:id',
  authorize(PERMISSIONS.USERS_WRITE),
  validate({ body: updateUserSchema }),
  asyncHandler(async (req, res) => {
    const user = await updateUser(req.params.id, req.body, req.user, req);
    res.json({ user });
  })
);

router.post(
  '/:id/resend-invite',
  authorize(PERMISSIONS.USERS_WRITE),
  asyncHandler(async (req, res) => {
    res.json(await resendInvite(req.params.id, req.user, req));
  })
);

router.post(
  '/:id/revoke-sessions',
  authorize(PERMISSIONS.USERS_WRITE),
  asyncHandler(async (req, res) => {
    await revokeUserSessions(req.params.id, req.user, req);
    res.json({ success: true });
  })
);

router.post(
  '/:id/force-password-reset',
  authorize(PERMISSIONS.USERS_WRITE),
  asyncHandler(async (req, res) => {
    res.json(await forcePasswordReset(req.params.id, req.user, req));
  })
);

export default router;
