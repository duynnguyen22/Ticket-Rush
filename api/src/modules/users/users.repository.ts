import { Injectable } from '@nestjs/common';
import { UserRole } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { NewUser, UserAccount, UserCredentials } from './users.types';

const ACCOUNT_FIELDS = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  createdAt: true,
} as const;

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<UserAccount | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: ACCOUNT_FIELDS,
    });
  }

  findCredentialsByEmail(email: string): Promise<UserCredentials | null> {
    return this.prisma.user.findUnique({
      where: { email },
      select: { ...ACCOUNT_FIELDS, passwordHash: true },
    });
  }

  existsByEmail(email: string): Promise<boolean> {
    return this.prisma.user
      .count({ where: { email } })
      .then((count) => count > 0);
  }

  create(user: NewUser): Promise<UserAccount> {
    return this.prisma.user.create({
      data: { ...user, role: UserRole.BUYER },
      select: ACCOUNT_FIELDS,
    });
  }

  updateRole(id: string, role: UserRole): Promise<UserAccount> {
    return this.prisma.user.update({
      where: { id },
      data: { role },
      select: ACCOUNT_FIELDS,
    });
  }
}
