import type { User } from '@prisma/client';
import type { PublicUser } from '../../../shared/protocol.ts';

export function toPublicUser(u: Pick<User, 'id' | 'name' | 'avatarUrl' | 'nativeLanguage'>, online?: boolean): PublicUser {
  return { id: u.id, name: u.name, avatarUrl: u.avatarUrl, nativeLanguage: u.nativeLanguage, online };
}

export function toSelf(u: User) {
  const { passwordHash: _omit, ...rest } = u;
  return rest;
}

export const publicUserSelect = { id: true, name: true, avatarUrl: true, nativeLanguage: true, bio: true, lastSeenAt: true } as const;
