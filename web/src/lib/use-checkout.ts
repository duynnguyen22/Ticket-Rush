"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, cancelOrder, createOrder, payOrder } from "@/lib/api";
import { clearSession } from "@/lib/session";
import type { OrderResponse } from "@/types/api";

const BUY_CONFLICT_MESSAGE =
  "One of these seats was just taken. The map has been refreshed.";
const ORDER_CONFLICT_MESSAGE =
  "This hold has expired or the order was already processed.";

interface UseCheckoutOptions {
  accessToken: string | null;
  loginHref: string;
  onClearSelection: () => void;
}

export interface CheckoutState {
  submitting: boolean;
  error: string | null;
  order: OrderResponse | null;
  setError: (message: string | null) => void;
  resetOrder: () => void;
  buy: (seatIds: string[]) => Promise<void>;
  pay: () => Promise<void>;
  cancel: () => Promise<void>;
}

type CheckoutErrorAction =
  | { kind: "unauthorized" }
  | { kind: "conflict"; message: string }
  | { kind: "message"; message: string };

interface PendingAttempt {
  signature: string;
  key: string;
}

function mapCheckoutError(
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
  if (err.status === 403) {
    return {
      kind: "message",
      message: "Only buyer accounts can buy tickets.",
    };
  }
  return { kind: "message", message: err.message };
}

function attemptSignature(seatIds: string[]): string {
  return [...seatIds].sort().join(",");
}

export function useCheckout({
  accessToken,
  loginHref,
  onClearSelection,
}: UseCheckoutOptions): CheckoutState {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderResponse | null>(null);
  const pendingAttemptRef = useRef<PendingAttempt | null>(null);

  function getIdempotencyKey(seatIds: string[]): string {
    const signature = attemptSignature(seatIds);
    const current = pendingAttemptRef.current;
    if (current && current.signature === signature) {
      return current.key;
    }
    const key = crypto.randomUUID();
    pendingAttemptRef.current = { signature, key };
    return key;
  }

  function handleError(
    err: unknown,
    conflictMessage: string,
    clearSelectionOnConflict: boolean,
  ): void {
    const action = mapCheckoutError(err, conflictMessage);
    if (action.kind === "unauthorized") {
      clearSession();
      router.push(loginHref);
      return;
    }
    setError(action.message);
    if (action.kind === "conflict") {
      if (clearSelectionOnConflict) {
        onClearSelection();
      }
      router.refresh();
    }
  }

  async function buy(seatIds: string[]): Promise<void> {
    if (!accessToken || seatIds.length === 0 || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    const idempotencyKey = getIdempotencyKey(seatIds);
    try {
      const created = await createOrder(accessToken, seatIds, idempotencyKey);
      pendingAttemptRef.current = null;
      setOrder(created);
      onClearSelection();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        pendingAttemptRef.current = null;
      }
      handleError(err, BUY_CONFLICT_MESSAGE, true);
    } finally {
      setSubmitting(false);
    }
  }

  async function runOrderAction(
    request: (token: string, orderId: string) => Promise<OrderResponse>,
  ): Promise<void> {
    if (!accessToken || !order || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await request(accessToken, order.id);
      setOrder(updated);
      router.refresh();
    } catch (err) {
      handleError(err, ORDER_CONFLICT_MESSAGE, false);
    } finally {
      setSubmitting(false);
    }
  }

  function resetOrder(): void {
    pendingAttemptRef.current = null;
    setOrder(null);
    setError(null);
    router.refresh();
  }

  return {
    submitting,
    error,
    order,
    setError,
    resetOrder,
    buy,
    pay: () => runOrderAction(payOrder),
    cancel: () => runOrderAction(cancelOrder),
  };
}
