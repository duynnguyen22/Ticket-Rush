import { UserRole } from '../../generated/prisma/enums';

/** A user as the rest of the app sees it: never carries the password hash. */
export interface UserAccount {
  id: string;
  email: string;
  fullName: string | null;
  role: UserRole;
  createdAt: Date;
}

/** Only for verifying a password at login. */
export interface UserCredentials extends UserAccount {
  passwordHash: string;
}

export interface NewUser {
  email: string;
  passwordHash: string;
  fullName?: string;
}
