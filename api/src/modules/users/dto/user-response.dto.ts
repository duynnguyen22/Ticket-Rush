import { UserRole } from '../../../generated/prisma/enums';
import { UserAccount } from '../users.types';

export class UserResponseDto {
  id!: string;
  email!: string;
  fullName!: string | null;
  role!: UserRole;
  createdAt!: string;

  static from(user: UserAccount): UserResponseDto {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
