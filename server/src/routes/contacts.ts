import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/db.ts';
import { ah, HttpError } from '../lib/http.ts';
import { AuthedRequest, requireAuth } from '../lib/auth.ts';
import { publicUserSelect } from '../lib/serialize.ts';
import { isOnline } from '../realtime/presence.ts';

export const contactsRouter = Router();
contactsRouter.use(requireAuth);

contactsRouter.get(
  '/',
  ah(async (req, res) => {
    const rows = await prisma.contact.findMany({
      where: { ownerId: (req as AuthedRequest).userId },
      select: { contact: { select: publicUserSelect } },
    });
    const contacts = rows
      .map((r) => ({ ...r.contact, online: isOnline(r.contact.id) }))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
    res.json({ contacts });
  }),
);

contactsRouter.post(
  '/',
  ah(async (req, res) => {
    const { userId } = z.object({ userId: z.string().min(1) }).parse(req.body);
    const me = (req as AuthedRequest).userId;
    if (userId === me) throw new HttpError(400, "You can't add yourself");
    const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!target) throw new HttpError(404, 'User not found');
    // Contacts are mutual so both sides see each other's presence and can call.
    await prisma.$transaction([
      prisma.contact.upsert({ where: { ownerId_contactId: { ownerId: me, contactId: userId } }, create: { ownerId: me, contactId: userId }, update: {} }),
      prisma.contact.upsert({ where: { ownerId_contactId: { ownerId: userId, contactId: me } }, create: { ownerId: userId, contactId: me }, update: {} }),
    ]);
    res.status(201).json({ ok: true });
  }),
);

contactsRouter.delete(
  '/:userId',
  ah(async (req, res) => {
    await prisma.contact.deleteMany({ where: { ownerId: (req as AuthedRequest).userId, contactId: req.params.userId } });
    res.json({ ok: true });
  }),
);
