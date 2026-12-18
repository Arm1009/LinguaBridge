import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/db.ts';
import { ah, HttpError } from '../lib/http.ts';
import { AuthedRequest, requireAuth } from '../lib/auth.ts';
import { publicUserSelect, toSelf } from '../lib/serialize.ts';
import { isOnline } from '../realtime/presence.ts';
import { isLanguageCode } from '../../../shared/languages.ts';
import { isSignLanguageCode } from '../../../shared/signLanguages.ts';

export const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(path.join(UPLOAD_DIR, 'avatars'), { recursive: true });

const ALLOWED = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(UPLOAD_DIR, 'avatars'),
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + ALLOWED.get(file.mimetype)),
  }),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED.has(file.mimetype)) cb(null, true);
    else cb(new HttpError(415, 'Only JPEG, PNG or WebP images are allowed'));
  },
});

export const usersRouter = Router();
usersRouter.use(requireAuth);

const lang = z.string().refine(isLanguageCode, 'Unsupported language');
const updateSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    bio: z.string().trim().max(280).nullable(),
    nativeLanguage: lang,
    subtitleLanguage: lang,
    autoDetect: z.boolean(),
    showOriginal: z.boolean(),
    voiceTranslation: z.boolean(),
    voiceGender: z.enum(['female', 'male']),
    signMode: z.boolean(),
    signLanguage: z.string().refine(isSignLanguageCode, 'Unsupported sign language'),
  })
  .partial();

usersRouter.patch(
  '/me',
  ah(async (req, res) => {
    const data = updateSchema.parse(req.body);
    const user = await prisma.user.update({ where: { id: (req as AuthedRequest).userId }, data });
    res.json({ user: toSelf(user) });
  }),
);

usersRouter.post(
  '/me/avatar',
  upload.single('avatar'),
  ah(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'No image uploaded');
    const userId = (req as AuthedRequest).userId;
    const prev = await prisma.user.findUnique({ where: { id: userId }, select: { avatarUrl: true } });
    const user = await prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: `/uploads/avatars/${req.file.filename}` },
    });
    if (prev?.avatarUrl?.startsWith('/uploads/avatars/')) {
      fs.promises.unlink(path.join(UPLOAD_DIR, 'avatars', path.basename(prev.avatarUrl))).catch(() => {});
    }
    res.json({ user: toSelf(user) });
  }),
);

usersRouter.get(
  '/search',
  ah(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) return res.json({ users: [] });
    const me = (req as AuthedRequest).userId;
    const users = await prisma.user.findMany({
      where: {
        id: { not: me },
        OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { equals: q.toLowerCase() } }],
      },
      select: { ...publicUserSelect, contactOf: { where: { ownerId: me }, select: { id: true } } },
      take: 20,
      orderBy: { name: 'asc' },
    });
    res.json({
      users: users.map(({ contactOf, ...u }) => ({ ...u, online: isOnline(u.id), isContact: contactOf.length > 0 })),
    });
  }),
);

usersRouter.get(
  '/:id',
  ah(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: publicUserSelect });
    if (!user) throw new HttpError(404, 'User not found');
    res.json({ user: { ...user, online: isOnline(user.id) } });
  }),
);
