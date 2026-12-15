import { IsEnum } from 'class-validator';
import { UserRole } from '../../../generated/prisma/enums';

export class ChangeRoleDto {
  @IsEnum(UserRole)
  role!: UserRole;
}
