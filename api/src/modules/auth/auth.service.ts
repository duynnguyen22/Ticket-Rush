import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { UsersService } from '../users/users.service';
import { UserAccount } from '../users/users.types';
import { AuthSession } from './auth.types';
import { RegisterDto } from './dto/register.dto';
import { PASSWORD_HASHER, type PasswordHasher } from './password-hasher';
import { RefreshTokensRepository } from './refresh-tokens.repository';
import { TokenService } from './token.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
    private readonly refreshTokens: RefreshTokensRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
  ) {}

  async register(dto: RegisterDto): Promise<UserAccount> {
    const passwordHash = await this.hasher.hash(dto.password);
    return this.users.createBuyer({
      email: dto.email,
      passwordHash,
      fullName: dto.fullName,
    });
  }

  async login(email: string, password: string): Promise<AuthSession> {
    const user = await this.users.findCredentialsByEmail(email);
    const valid = await this.hasher.verify(
      password,
      user?.passwordHash ?? null,
    );
    if (!user || !valid) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.startSession(user);
  }

  /** Rotation: every refresh revokes the old token and issues a new one in the same family. */
  async refresh(token: string | undefined): Promise<AuthSession> {
    const stored = token
      ? await this.refreshTokens.findByHash(this.tokens.hashRefreshToken(token))
      : null;
    if (!stored || stored.expiresAt <= new Date()) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (!(await this.refreshTokens.revokeIfActive(stored.id))) {
      await this.refreshTokens.revokeFamily(stored.familyId);
      throw new UnauthorizedException('Refresh token reuse detected');
    }
    const user = await this.users.getById(stored.userId);
    return this.startSession(user, stored.familyId);
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    const stored = await this.refreshTokens.findByHash(
      this.tokens.hashRefreshToken(token),
    );
    if (stored) await this.refreshTokens.revokeFamily(stored.familyId);
  }

  private async startSession(
    user: UserAccount,
    familyId: string = randomUUID(),
  ): Promise<AuthSession> {
    const refresh = this.tokens.issueRefreshToken();
    await this.refreshTokens.create({
      userId: user.id,
      familyId,
      tokenHash: refresh.tokenHash,
      expiresAt: refresh.expiresAt,
    });
    return {
      accessToken: await this.tokens.signAccessToken(user),
      expiresIn: this.tokens.accessTtlSeconds,
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
      user,
    };
  }
}
