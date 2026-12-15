import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import { UserRole } from '../../generated/prisma/enums';
import { UsersRepository } from './users.repository';
import { NewUser, UserAccount, UserCredentials } from './users.types';

@Injectable()
export class UsersService {
  constructor(private readonly users: UsersRepository) {}

  async getById(id: string): Promise<UserAccount> {
    const user = await this.users.findById(id);
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  findCredentialsByEmail(email: string): Promise<UserCredentials | null> {
    return this.users.findCredentialsByEmail(email);
  }

  /** Public sign-up always creates a BUYER; only an admin can promote. */
  async createBuyer(user: NewUser): Promise<UserAccount> {
    if (await this.users.existsByEmail(user.email)) {
      throw new ConflictException('Email is already registered');
    }
    return this.users.create(user);
  }

  async changeRole(
    actor: AuthUser,
    userId: string,
    role: UserRole,
  ): Promise<UserAccount> {
    if (actor.id === userId) {
      throw new BadRequestException('Admins cannot change their own role');
    }
    await this.getById(userId);
    return this.users.updateRole(userId, role);
  }
}
