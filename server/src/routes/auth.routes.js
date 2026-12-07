import { Router } from 'express';
import { asyncHandler } from '../utils/apiError.js';
import { validate } from '../middleware/validate.middleware.js';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  loginLimiter,
  passwordResetLimiter,
  registerLimiter,
} from '../middleware/rateLimit.middleware.js';
import {
  acceptInviteSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  preferencesSchema,
  profileSchema,
  registerSchema,
  resetPasswordSchema,
} from '../validation/schemas.js';
import {
  acceptInvite,
  changePassword,
  forgotPassword,
  listSessions,
  login,
  logout,
  logoutAll,
  refresh,
  register,
  resetPassword,
  revokeSession,
} from '../modules/auth/auth.service.js';
import { updatePreferences, updateProfile } from '../modules/users/users.service.js';

const router = Router();

router.post(
  '/register',
  registerLimiter,
  validate({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    const result = await register(req.body, req, res);
    res.status(201).json(result);
  })
);

router.post(
  '/login',
  loginLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const result = await login(req.body, req, res);
    res.json(result);
  })
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const result = await refresh(req, res);
    res.json(result);
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    await logout(req, res);
    res.json({ success: true });
  })
);

router.post(
  '/forgot-password',
  passwordResetLimiter,
  validate({ body: forgotPasswordSchema }),
  asyncHandler(async (req, res) => {
    const result = await forgotPassword(req.body, req);
    res.json(result);
  })
);

router.post(
  '/reset-password',
  passwordResetLimiter,
  validate({ body: resetPasswordSchema }),
  asyncHandler(async (req, res) => {
    const result = await resetPassword(req.body, req, res);
    res.json(result);
  })
);

router.post(
  '/accept-invite',
  validate({ body: acceptInviteSchema }),
  asyncHandler(async (req, res) => {
    const result = await acceptInvite(req.body, req, res);
    res.json(result);
  })
);

router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({ user: req.user.toSafeJSON() });
  })
);

router.patch(
  '/me',
  authenticate,
  validate({ body: profileSchema }),
  asyncHandler(async (req, res) => {
    const user = await updateProfile(req.user, req.body);
    res.json({ user });
  })
);

router.patch(
  '/me/preferences',
  authenticate,
  validate({ body: preferencesSchema }),
  asyncHandler(async (req, res) => {
    const user = await updatePreferences(req.user, req.body);
    res.json({ user });
  })
);

router.post(
  '/change-password',
  authenticate,
  validate({ body: changePasswordSchema }),
  asyncHandler(async (req, res) => {
    const result = await changePassword(req.body, req, res);
    res.json(result);
  })
);

router.get(
  '/sessions',
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({ data: await listSessions(req) });
  })
);

router.delete(
  '/sessions/:id',
  authenticate,
  asyncHandler(async (req, res) => {
    await revokeSession(req.params.id, req, res);
    res.json({ success: true });
  })
);

router.post(
  '/logout-all',
  authenticate,
  asyncHandler(async (req, res) => {
    await logoutAll(req, res);
    res.json({ success: true });
  })
);

export default router;
