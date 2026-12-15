import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfigService } from '../../config/app-config.service';
import { UserRole } from '../../generated/prisma/enums';
import { UsersService } from '../users/users.service';
import { NewUser, UserAccount, UserCredentials } from '../users/users.types';
import { AuthService } from './auth.service';
import { NewRefreshToken, StoredRefreshToken } from './auth.types';
import { PasswordHasher } from './password-hasher';
import { RefreshTokensRepository } from './refresh-tokens.repository';
import { TokenService } from './token.service';

class FakeUsers {
  rows: UserCredentials[] = [];

  createBuyer(user: NewUser): Promise<UserAccount> {
    if (this.rows.some((row) => row.email === user.email)) {
      return Promise.reject(new ConflictException());
    }
    const row: UserCredentials = {
      id: `user-${this.rows.length + 1}`,
      email: user.email,
      fullName: user.fullName ?? null,
      passwordHash: user.passwordHash,
      role: UserRole.BUYER,
      createdAt: new Date(),
    };
    this.rows.push(row);
    return Promise.resolve(row);
  }

  findCredentialsByEmail(email: string): Promise<UserCredentials | null> {
    return Promise.resolve(
      this.rows.find((row) => row.email === email) ?? null,
    );
  }

  getById(id: string): Promise<UserAccount> {
    const row = this.rows.find((r) => r.id === id);
    return row ? Promise.resolve(row) : Promise.reject(new Error('not found'));
  }
}

type TokenRow = StoredRefreshToken & { tokenHash: string };

class FakeRefreshTokens {
  rows: TokenRow[] = [];

  create(token: NewRefreshToken): Promise<void> {
    this.rows.push({ ...token, id: `rt-${this.rows.length}`, revokedAt: null });
    return Promise.resolve();
  }

  findByHash(tokenHash: string): Promise<StoredRefreshToken | null> {
    return Promise.resolve(
      this.rows.find((r) => r.tokenHash === tokenHash) ?? null,
    );
  }

  revokeIfActive(id: string): Promise<boolean> {
    const row = this.rows.find((r) => r.id === id && r.revokedAt === null);
    if (row) row.revokedAt = new Date();
    return Promise.resolve(row !== undefined);
  }

  revokeFamily(familyId: string): Promise<void> {
    this.rows
      .filter((r) => r.familyId === familyId && r.revokedAt === null)
      .forEach((r) => (r.revokedAt = new Date()));
    return Promise.resolve();
  }
}

const fakeHasher = {
  hash: (password: string) => Promise.resolve(`hashed:${password}`),
  verify: jest.fn((password: string, hash: string | null) =>
    Promise.resolve(hash === `hashed:${password}`),
  ),
} satisfies PasswordHasher;

function buildService() {
  const users = new FakeUsers();
  const refreshTokens = new FakeRefreshTokens();
  const config = { jwtAccessTtlSeconds: 900, refreshTokenTtlDays: 7 };
  const tokens = new TokenService(
    new JwtService({ secret: 'x'.repeat(32), signOptions: { expiresIn: 900 } }),
    config as unknown as AppConfigService,
  );
  const service = new AuthService(
    users as unknown as UsersService,
    tokens,
    refreshTokens as unknown as RefreshTokensRepository,
    fakeHasher,
  );
  return { service, users, refreshTokens };
}

const CREDENTIALS = { email: 'bao@ticketrush.test', password: 'correct-horse' };

describe('AuthService', () => {
  let ctx: ReturnType<typeof buildService>;

  beforeEach(async () => {
    ctx = buildService();
    await ctx.service.register(CREDENTIALS);
  });

  it('registers a BUYER with a hashed password', () => {
    expect(ctx.users.rows[0]).toMatchObject({
      role: UserRole.BUYER,
      passwordHash: 'hashed:correct-horse',
    });
  });

  it('rejects a duplicate email', async () => {
    await expect(ctx.service.register(CREDENTIALS)).rejects.toThrow(
      ConflictException,
    );
  });

  it('returns the same 401 for a wrong password and an unknown email', async () => {
    const wrong = ctx.service.login(CREDENTIALS.email, 'nope');
    const unknown = ctx.service.login('ghost@ticketrush.test', 'nope');
    await expect(wrong).rejects.toThrow('Invalid email or password');
    await expect(unknown).rejects.toThrow('Invalid email or password');
    // Unknown email still runs the hasher, so timing does not reveal which emails exist.
    expect(fakeHasher.verify).toHaveBeenCalledWith('nope', null);
  });

  it('stores only the hash of the refresh token', async () => {
    const session = await ctx.service.login(
      CREDENTIALS.email,
      CREDENTIALS.password,
    );
    expect(ctx.refreshTokens.rows[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(ctx.refreshTokens.rows[0].tokenHash).not.toBe(session.refreshToken);
  });

  it('rotates: refresh revokes the old token and keeps the family', async () => {
    const first = await ctx.service.login(
      CREDENTIALS.email,
      CREDENTIALS.password,
    );
    const second = await ctx.service.refresh(first.refreshToken);

    expect(second.refreshToken).not.toBe(first.refreshToken);
    const [oldRow, newRow] = ctx.refreshTokens.rows;
    expect(oldRow.revokedAt).not.toBeNull();
    expect(newRow.familyId).toBe(oldRow.familyId);
  });

  it('detects reuse and revokes the whole family', async () => {
    const first = await ctx.service.login(
      CREDENTIALS.email,
      CREDENTIALS.password,
    );
    const second = await ctx.service.refresh(first.refreshToken);

    await expect(ctx.service.refresh(first.refreshToken)).rejects.toThrow(
      'Refresh token reuse detected',
    );
    await expect(ctx.service.refresh(second.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects an expired or missing refresh token', async () => {
    const session = await ctx.service.login(
      CREDENTIALS.email,
      CREDENTIALS.password,
    );
    ctx.refreshTokens.rows[0].expiresAt = new Date(Date.now() - 1000);

    await expect(ctx.service.refresh(session.refreshToken)).rejects.toThrow(
      'Invalid refresh token',
    );
    await expect(ctx.service.refresh(undefined)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('logout revokes the family so the token cannot refresh', async () => {
    const session = await ctx.service.login(
      CREDENTIALS.email,
      CREDENTIALS.password,
    );
    await ctx.service.logout(session.refreshToken);
    await expect(ctx.service.refresh(session.refreshToken)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
