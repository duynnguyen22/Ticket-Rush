import { UserResponseDto } from '../../users/dto/user-response.dto';
import { AuthSession } from '../auth.types';

/** The refresh token is never in the body: it travels only in the httpOnly cookie. */
export class AuthResponseDto {
  accessToken!: string;
  tokenType!: 'Bearer';
  expiresIn!: number;
  user!: UserResponseDto;

  static from(session: AuthSession): AuthResponseDto {
    return {
      accessToken: session.accessToken,
      tokenType: 'Bearer',
      expiresIn: session.expiresIn,
      user: UserResponseDto.from(session.user),
    };
  }
}
