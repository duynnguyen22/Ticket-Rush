import { Injectable } from '@nestjs/common';
import { AdmissionTokens } from './admission-tokens';
import { AdmissionRepository } from './admission.repository';

@Injectable()
export class AdmissionService {
  constructor(
    private readonly tokens: AdmissionTokens,
    private readonly seats: AdmissionRepository,
  ) {}

  async permits(
    token: string,
    buyerId: string,
    seatIds: string[],
  ): Promise<boolean> {
    const eventId = this.tokens.verifiedEvent(token, buyerId);
    if (!eventId) return false;
    return this.seats.belongsToEvent(eventId, seatIds);
  }
}
