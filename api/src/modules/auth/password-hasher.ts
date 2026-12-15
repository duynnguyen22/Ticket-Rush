import { Injectable } from '@nestjs/common';
import bcrypt from 'bcrypt';

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /** With hash = null it still does the full work and returns false (no timing leak). */
  verify(password: string, hash: string | null): Promise<boolean>;
}

const BCRYPT_ROUNDS = 12;
// bcrypt hash of a random throwaway value; compared against when the email is unknown.
const DUMMY_HASH =
  '$2b$12$gojUpU2LyWxb4eBhfztPKemmQeOUdYVQmn0AmUIpDmZ8Mawnu9uD6';

@Injectable()
export class BcryptPasswordHasher implements PasswordHasher {
  hash(password: string): Promise<string> {
    return bcrypt.hash(password, BCRYPT_ROUNDS);
  }

  async verify(password: string, hash: string | null): Promise<boolean> {
    const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);
    return hash !== null && matches;
  }
}
