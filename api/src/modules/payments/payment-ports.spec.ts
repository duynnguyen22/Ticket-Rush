import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { ORDER_SETTLEMENT } from '../orders/order-settlement';
import { OutboxWriter } from '../outbox/outbox.writer';
import { ConfirmationConsumer } from './confirmation.consumer';
import { ConfirmationRepository } from './confirmation.repository';
import { WEBHOOK_SIMULATOR } from './payment-provider';
import { PaymentWorkers } from './payment-workers';
import { TicketsService } from './tickets.service';
import { TicketsRepository } from './tickets.repository';

describe('Payment ports', () => {
  it('delegates the sale through the injected Orders port in the outbox transaction', async () => {
    const capture = { orderId: 'order', paidAt: new Date() };
    const tx = {
      payment: { updateManyAndReturn: jest.fn().mockResolvedValue([capture]) },
    };
    const markPaid = jest.fn().mockResolvedValue('event');
    const orderPaid = jest.fn();
    const module = await Test.createTestingModule({
      providers: [
        ConfirmationRepository,
        {
          provide: PrismaService,
          useValue: {
            $transaction: (run: (client: typeof tx) => Promise<unknown>) =>
              run(tx),
          },
        },
        { provide: ORDER_SETTLEMENT, useValue: { markPaid } },
        { provide: OutboxWriter, useValue: { orderPaid } },
      ],
    }).compile();
    await module.get(ConfirmationRepository).confirm('payment');
    expect(markPaid).toHaveBeenCalledWith(tx, 'order', capture.paidAt);
    expect(orderPaid).toHaveBeenCalledWith(tx, 'order');
  });

  it('uses the simulator token without a concrete payment provider', async () => {
    const deliver = jest.fn();
    const module = await Test.createTestingModule({
      providers: [
        PaymentWorkers,
        { provide: WEBHOOK_SIMULATOR, useValue: { deliver } },
        { provide: ConfirmationConsumer, useValue: {} },
        { provide: TicketsService, useValue: {} },
      ],
    }).compile();
    const handlers = module.get(PaymentWorkers).handlers();
    const timestamp = new Date().toISOString();
    await handlers['mock-webhook']('payment', timestamp);
    expect(deliver).toHaveBeenCalledWith('payment', timestamp);
  });

  it('requires an owner unless the delivery path is used explicitly', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const module = await Test.createTestingModule({
      providers: [
        TicketsRepository,
        { provide: PrismaService, useValue: { order: { findFirst } } },
      ],
    }).compile();
    const tickets = module.get(TicketsRepository);
    await tickets.findOwned('order', '');
    expect(findFirst).not.toHaveBeenCalled();
    await tickets.findOwned('order', 'buyer');
    await tickets.findForDelivery('order');
    expect(findFirst.mock.calls).toEqual([
      [expect.objectContaining({ where: { id: 'order', userId: 'buyer' } })],
      [expect.objectContaining({ where: { id: 'order' } })],
    ]);
  });
});
