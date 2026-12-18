export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export const WEBHOOK_SIMULATOR = Symbol('WEBHOOK_SIMULATOR');
export interface WebhookSimulator {
  deliver(id: string, capturedAt: string): Promise<void>;
}

export interface PaymentProvider {
  readonly name: string;
  /** Retrying with the same payment ID must not charge twice. */
  create(paymentId: string): Promise<void>;
  /** Throws UnauthorizedException for absent or invalid signatures. */
  verify(body: Buffer, signature?: string): void;
}
