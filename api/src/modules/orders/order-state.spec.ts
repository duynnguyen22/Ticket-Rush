import { ConflictException } from '@nestjs/common';
import { OrderStatus } from '../../generated/prisma/enums';
import { assertTransition, canTransition } from './order-state';

describe('order state machine', () => {
  it.each([
    [OrderStatus.PENDING, OrderStatus.PAID],
    [OrderStatus.PENDING, OrderStatus.EXPIRED],
    [OrderStatus.PENDING, OrderStatus.CANCELLED],
  ])('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  it.each([
    [OrderStatus.PAID, OrderStatus.PAID],
    [OrderStatus.PAID, OrderStatus.CANCELLED],
    [OrderStatus.EXPIRED, OrderStatus.PAID],
    [OrderStatus.CANCELLED, OrderStatus.PENDING],
    [OrderStatus.PENDING, OrderStatus.PENDING],
  ])('rejects %s -> %s with 409', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
    expect(() => assertTransition(from, to)).toThrow(ConflictException);
  });
});
