import { ApiError, formatApiError } from "@/lib/api";
import type { UserRole } from "@/types/api";

export const BUY_CONFLICT_MESSAGE =
  "One of these seats was just taken. The map has been refreshed.";
export const ORDER_CONFLICT_MESSAGE =
  "This hold has expired or the order was already processed.";
export const PAYMENT_TIMEOUT_MESSAGE =
  "Payment confirmation is taking longer than expected. Please check status again in a moment.";

export type CheckoutErrorAction =
  | { kind: "unauthorized" }
  | { kind: "conflict"; message: string }
  | { kind: "message"; message: string };

export function isAdmissionError(
  err: ApiError,
  userRole: UserRole | null,
): boolean {
  if (err.status !== 403) {
    return false;
  }
  return userRole === "BUYER" || /queue|admission|waiting/i.test(err.message);
}

export function mapCheckoutError(
  err: unknown,
  conflictMessage: string,
): CheckoutErrorAction {
  if (!(err instanceof ApiError)) {
    return {
      kind: "message",
      message: "Could not complete your order. Please try again.",
    };
  }
  if (err.status === 409) {
    return { kind: "conflict", message: conflictMessage };
  }
  if (err.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "message", message: formatApiError(err) };
}

export function attemptSignature(seatIds: string[]): string {
  return [...seatIds].sort().join(",");
}
