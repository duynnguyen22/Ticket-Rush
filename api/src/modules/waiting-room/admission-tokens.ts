import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../../config/app-config.service';

@Injectable()
export class AdmissionTokens {
  constructor(
    @Inject(AppConfigService)
    private readonly config: Pick<AppConfigService, 'jwtAccessSecret'>,
  ) {}

  issue(buyerId: string, eventId: string, expiry: number): string {
    const grant = `${eventId}.${expiry}`;
    const signature = createHmac('sha256', this.config.jwtAccessSecret)
      .update(`admission:v1:${buyerId}:${grant}`)
      .digest('base64url');
    return `${grant}.${signature}`;
  }

  verifiedEvent(token: string, buyerId: string): string | null {
    const [eventId, millis] = token.split('.');
    const expiry = Number(millis);
    if (!Number.isSafeInteger(expiry) || expiry <= Date.now()) return null;
    const expected = Buffer.from(this.issue(buyerId, eventId, expiry));
    const actual = Buffer.from(token);
    return expected.length === actual.length &&
      timingSafeEqual(expected, actual)
      ? eventId
      : null;
  }
}
