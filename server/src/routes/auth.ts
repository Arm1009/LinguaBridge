import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/db.ts';
import { ah, HttpError } from '../lib/http.ts';
import { AuthedRequest, clearAuthCookie, requireAuth, setAuthCookie } from '../lib/auth.ts';
import { toSelf } from '../lib/serialize.ts';
import { isLanguageCode } from '../../../shared/languages.ts';

export const authRouter = Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });

const lang = z.string().refine(isLanguageCode, 'Unsupported language');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
  nativeLanguage: lang,
  subtitleLanguage: lang,
});

authRouter.post(
  '/register',
  limiter,
  ah(async (req, res) => {
    const data = registerSchema.parse(req.body);
    const exists = await prisma.user.findUnique({ where: { email: data.email } });
    if (exists) throw new HttpError(409, 'An account with this email already exists');
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: await bcrypt.hash(data.password, 12),
        nativeLanguage: data.nativeLanguage,
        subtitleLanguage: data.subtitleLanguage,
      },
    });
    setAuthCookie(res, user.id);
    res.status(201).json({ user: toSelf(user) });
  }),
);

const DUMMY_HASH = bcrypt.hashSync('timing-equalizer', 12);

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

authRouter.post(
  '/login',
  limiter,
  ah(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    // Compare against a dummy hash when the user doesn't exist to keep timing uniform.
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, 'Invalid email or password');
    setAuthCookie(res, user.id);
    res.json({ user: toSelf(user) });
  }),
);

authRouter.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

authRouter.get(
  '/me',
  requireAuth,
  ah(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: (req as AuthedRequest).userId } });
    if (!user) {
      clearAuthCookie(res);
      throw new HttpError(401, 'Not authenticated');
    }
    res.json({ user: toSelf(user) });
  }),
);
