import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../../common/auth/auth-user';
import { AppConfigService } from '../../config/app-config.service';
import { AdmissionService } from './admission.service';

export const ADMISSION_HEADER = 'X-Admission-Token';
// Guards run before the DTO pipe. Bound the seat lookup before hitting Postgres.
const order = z.object({ seatIds: z.array(z.guid()).min(1).max(10) });

@Injectable()
export class AdmissionGuard implements CanActivate {
  constructor(
    private readonly config: AppConfigService,
    private readonly admission: AdmissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.config.waitingRoomEnabled) return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const buyer = request.user;
    const token = request.get(ADMISSION_HEADER);
    const body = order.safeParse(request.body);
    if (
      !buyer ||
      !token ||
      !body.success ||
      !(await this.admission.permits(token, buyer.id, body.data.seatIds))
    ) {
      throw new ForbiddenException(
        'Please join the queue for this event before checkout',
      );
    }
    return true;
  }
}
