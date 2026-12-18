import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { toDataURL } from 'qrcode';
import { AppConfigService } from '../../config/app-config.service';
import { NOTIFICATION_CHANNEL } from './notification-channel';
import type { NotificationChannel } from './notification-channel';
import { TicketsRepository } from './tickets.repository';

@Injectable()
export class TicketsService {
  constructor(
    private readonly tickets: TicketsRepository,
    private readonly config: AppConfigService,
    @Inject(NOTIFICATION_CHANNEL) private readonly channel: NotificationChannel,
  ) {}

  async get(orderId: string, buyerId: string) {
    return (await this.build(orderId, buyerId)).ticket;
  }

  async send(orderId: string): Promise<void> {
    const { email, ticket } = await this.build(orderId);
    await this.channel.send(email, ticket);
  }

  private async build(orderId: string, buyerId?: string) {
    const order = await this.tickets.find(orderId, buyerId);
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'PAID')
      throw new ConflictException('Order is not paid');

    const code = `ticket:v1:${order.orderId}`;
    const signature = createHmac('sha256', this.config.ticketSigningSecret)
      .update(code)
      .digest('base64url');
    const qrDataUrl = await toDataURL(`${code}.${signature}`);
    return {
      email: order.email,
      ticket: {
        orderId: order.orderId,
        eventTitle: order.eventTitle,
        seats: order.seats,
        qrDataUrl,
      },
    };
  }
}
