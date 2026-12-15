import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../generated/prisma/enums';
import { AuthUser } from '../auth/auth-user';
import { RolesGuard } from './roles.guard';

function contextFor(user: AuthUser | undefined): ExecutionContext {
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };
  return context as unknown as ExecutionContext;
}

function guardAllowing(roles: UserRole[] | undefined): RolesGuard {
  const reflector = { getAllAndOverride: () => roles };
  return new RolesGuard(reflector as unknown as Reflector);
}

const buyer: AuthUser = { id: 'u1', role: UserRole.BUYER };
const organizer: AuthUser = { id: 'u2', role: UserRole.ORGANIZER };

describe('RolesGuard', () => {
  it('allows any authenticated user when the route lists no roles', () => {
    expect(guardAllowing(undefined).canActivate(contextFor(buyer))).toBe(true);
  });

  it('allows a listed role', () => {
    const guard = guardAllowing([UserRole.ORGANIZER, UserRole.ADMIN]);
    expect(guard.canActivate(contextFor(organizer))).toBe(true);
  });

  it('throws 403 for a role that is not listed', () => {
    const guard = guardAllowing([UserRole.ORGANIZER, UserRole.ADMIN]);
    expect(() => guard.canActivate(contextFor(buyer))).toThrow(
      ForbiddenException,
    );
  });

  it('throws 403 when no user is attached', () => {
    const guard = guardAllowing([UserRole.ADMIN]);
    expect(() => guard.canActivate(contextFor(undefined))).toThrow(
      ForbiddenException,
    );
  });
});
