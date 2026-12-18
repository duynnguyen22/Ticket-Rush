import { ApiError, getOrder } from "@/lib/api";
import type { OrderResponse } from "@/types/api";

export const PAYMENT_POLL_INTERVAL_MS = 1_000;
export const PAYMENT_POLL_TIMEOUT_MS = 30_000;

export interface PollOrderOptions {
  accessToken: string;
  orderId: string;
  signal: AbortSignal;
  intervalMs?: number;
  timeoutMs?: number;
}

export type PollOrderResult =
  | { kind: "settled"; order: OrderResponse }
  | { kind: "timeout" }
  | { kind: "aborted" };

function waitForDelay(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    function onAbort(): void {
      window.clearTimeout(timer);
      resolve(false);
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function pollOrderUntilSettled({
  accessToken,
  orderId,
  signal,
  intervalMs = PAYMENT_POLL_INTERVAL_MS,
  timeoutMs = PAYMENT_POLL_TIMEOUT_MS,
}: PollOrderOptions): Promise<PollOrderResult> {
  const deadline = Date.now() + timeoutMs;

  while (!signal.aborted) {
    try {
      const order = await getOrder(accessToken, orderId);
      if (signal.aborted) {
        return { kind: "aborted" };
      }
      if (order.status !== "PENDING") {
        return { kind: "settled", order };
      }
    } catch (err) {
      if (signal.aborted) {
        return { kind: "aborted" };
      }
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        throw err;
      }
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return { kind: "timeout" };
    }
    const waited = await waitForDelay(Math.min(intervalMs, remaining), signal);
    if (!waited) {
      return { kind: "aborted" };
    }
  }

  return { kind: "aborted" };
}
