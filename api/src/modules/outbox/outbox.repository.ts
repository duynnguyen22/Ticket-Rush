import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface OrderEvent {
  id: string;
  aggregateType: string;
  aggregateId: string;
  type: string;
  payload: unknown;
}

@Injectable()
export class OutboxRepository {
  constructor(private readonly prisma: PrismaService) {}

  publishBatch(
    publish: (event: OrderEvent) => Promise<boolean>,
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<OrderEvent[]>`
        SELECT id, aggregate_type AS "aggregateType", aggregate_id AS "aggregateId", type, payload
        FROM outbox_events WHERE published_at IS NULL
        ORDER BY created_at, id LIMIT 50 FOR UPDATE SKIP LOCKED
      `;
      if (!rows.length) return 0;
      const results = await Promise.all(rows.map(publish));
      const published = rows.filter((_, i) => results[i]).map((row) => row.id);
      await tx.outboxEvent.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: { attempts: { increment: 1 } },
      });
      await tx.outboxEvent.updateMany({
        where: { id: { in: published } },
        data: { publishedAt: new Date() },
      });
      return published.length;
    });
  }

  recover(before: Date) {
    return this.prisma.$executeRaw`
      UPDATE outbox_events SET published_at=NULL WHERE id IN (
        SELECT e.id FROM outbox_events e
        WHERE e.type='OrderPaid' AND e.published_at < ${before}
          AND NOT EXISTS (SELECT 1 FROM order_event_receipts r WHERE r.event_id=e.id)
        ORDER BY e.published_at,e.id LIMIT 100 FOR UPDATE SKIP LOCKED
      )`;
  }

  async received(eventId: string): Promise<boolean> {
    return !!(await this.prisma.orderEventReceipt.findUnique({
      where: { eventId },
    }));
  }

  async recordOnce(eventId: string): Promise<void> {
    await this.prisma.orderEventReceipt.createMany({
      data: [{ eventId }],
      skipDuplicates: true,
    });
  }
}
