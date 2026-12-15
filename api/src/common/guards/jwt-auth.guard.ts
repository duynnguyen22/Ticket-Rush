import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import {
  AccessTokenPayload,
  AuthenticatedRequest,
  isAccessTokenPayload,
} from '../auth/auth-user';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/** Global: every route needs a valid access token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const payload = await this.verify(bearerToken(request));
    request.user = { id: payload.sub, role: payload.role };
    return true;
  }

  private async verify(token: string | undefined): Promise<AccessTokenPayload> {
    if (!token) throw new UnauthorizedException('Missing access token');
    const payload: unknown = await this.jwt
      .verifyAsync<object>(token)
      .catch(() => undefined);
    if (!isAccessTokenPayload(payload)) {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    return payload;
  }
}

function bearerToken(request: AuthenticatedRequest): string | undefined {
  const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
  return scheme === 'Bearer' ? token : undefined;
}
