import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';

interface NewEvent {
  aggregateType: string;
  aggregateId: string;
  type: string;
  payload: Prisma.InputJsonObject;
}

@Injectable()
export class OutboxWriter {
  orderPaid(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    return this.write(tx, {
      aggregateType: 'Order',
      aggregateId: orderId,
      type: 'OrderPaid',
      payload: { orderId },
    });
  }

  async write(tx: Prisma.TransactionClient, event: NewEvent): Promise<void> {
    await tx.outboxEvent.create({ data: event });
  }
}
