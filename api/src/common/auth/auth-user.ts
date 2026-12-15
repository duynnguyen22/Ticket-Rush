import { Request } from 'express';
import { UserRole } from '../../generated/prisma/enums';

/** Who is calling, as proven by a valid access token. */
export interface AuthUser {
  id: string;
  role: UserRole;
}

/** Claims inside the access token (JWT). */
export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
}

export type AuthenticatedRequest = Request & { user?: AuthUser };

export function isAccessTokenPayload(
  value: unknown,
): value is AccessTokenPayload {
  if (typeof value !== 'object' || value === null) return false;
  const { sub, role } = value as Record<string, unknown>;
  return (
    typeof sub === 'string' &&
    Object.values(UserRole).includes(role as UserRole)
  );
}
