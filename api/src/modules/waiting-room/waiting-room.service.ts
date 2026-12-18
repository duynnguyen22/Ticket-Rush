import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { AdmissionTokens } from './admission-tokens';
import { QueueStore } from './queue.store';

@Injectable()
export class WaitingRoomService {
  constructor(
    private readonly store: QueueStore,
    private readonly tokens: AdmissionTokens,
    private readonly config: AppConfigService,
  ) {}

  async status(eventId: string, buyerId: string, action: 'join' | 'poll') {
    if (!this.config.waitingRoomEnabled) {
      return {
        position: 0,
        admitted: true,
        admissionToken: null,
        expiresAt: null,
      };
    }
    const { position, expiry } = await this.store.status(
      eventId,
      buyerId,
      action,
    );
    return {
      position,
      admitted: expiry > 0,
      admissionToken: expiry
        ? this.tokens.issue(buyerId, eventId, expiry)
        : null,
      expiresAt: expiry ? new Date(expiry).toISOString() : null,
    };
  }
}
