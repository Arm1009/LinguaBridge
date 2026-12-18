import { Router } from 'express';
import { prisma } from '../lib/db.ts';
import { ah } from '../lib/http.ts';
import { AuthedRequest, requireAuth } from '../lib/auth.ts';
import { isOnline } from '../realtime/presence.ts';

export const callsRouter = Router();
callsRouter.use(requireAuth);

const userSel = { select: { id: true, name: true, avatarUrl: true, nativeLanguage: true } } as const;

callsRouter.get(
  '/',
  ah(async (req, res) => {
    const me = (req as AuthedRequest).userId;
    const take = Math.min(Number(req.query.limit) || 50, 100);
    const calls = await prisma.call.findMany({
      where: { OR: [{ callerId: me }, { calleeId: me }], status: { notIn: ['RINGING', 'ACTIVE'] } },
      orderBy: { createdAt: 'desc' },
      take,
      include: { caller: userSel, callee: userSel },
    });
    res.json({
      calls: calls.map((c) => {
        const outgoing = c.callerId === me;
        const peer = outgoing ? c.callee : c.caller;
        return {
          id: c.id,
          direction: outgoing ? 'outgoing' : 'incoming',
          status: c.status,
          peer: { ...peer, online: isOnline(peer.id) },
          myLanguage: outgoing ? c.callerLanguage : c.calleeLanguage,
          peerLanguage: outgoing ? c.calleeLanguage : c.callerLanguage,
          createdAt: c.createdAt,
          durationSec: c.durationSec,
        };
      }),
    });
  }),
);

callsRouter.get(
  '/stats',
  ah(async (req, res) => {
    const me = (req as AuthedRequest).userId;
    const where = { OR: [{ callerId: me }, { calleeId: me }], status: 'COMPLETED' as const };
    const [agg, contacts] = await Promise.all([
      prisma.call.aggregate({ where, _count: true, _sum: { durationSec: true } }),
      prisma.contact.count({ where: { ownerId: me } }),
    ]);
    res.json({ totalCalls: agg._count, totalSeconds: agg._sum.durationSec ?? 0, contacts });
  }),
);
