import { ForbiddenException, Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { AdmissionTokens } from './admission-tokens';
import { AdmissionRepository } from './admission.repository';
import { QueueStore } from './queue.store';

export const ADMISSION_HEADER = 'X-Admission-Token';

@Injectable()
export class AdmissionService {
  constructor(
    private readonly tokens: AdmissionTokens,
    private readonly seats: AdmissionRepository,
    private readonly grants: QueueStore,
    private readonly config: AppConfigService,
  ) {}

  async consume(
    token: string | undefined,
    buyerId: string,
    seatIds: string[],
  ): Promise<void> {
    if (!this.config.waitingRoomEnabled) return;
    const eventId = token && this.tokens.verifiedEvent(token, buyerId);
    if (
      !token ||
      !eventId ||
      !(await this.seats.belongsToEvent(eventId, seatIds)) ||
      !(await this.grants.consume(eventId, buyerId, token.split('.')[1]))
    ) {
      throw new ForbiddenException(
        'Please join the queue for this event before checkout',
      );
    }
  }
}
