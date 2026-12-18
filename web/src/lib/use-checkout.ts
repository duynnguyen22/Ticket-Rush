"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, cancelOrder, createOrder, formatApiError } from "@/lib/api";
import {
  attemptSignature,
  BUY_CONFLICT_MESSAGE,
  isAdmissionError,
  mapCheckoutError,
  ORDER_CONFLICT_MESSAGE,
} from "@/lib/checkout-helpers";
import { clearSession } from "@/lib/session";
import { usePaymentConfirmation } from "@/lib/use-payment-confirmation";
import type { OrderResponse, UserRole } from "@/types/api";

interface UseCheckoutOptions {
  accessToken: string | null;
  userRole: UserRole | null;
  admissionToken: string | null;
  loginHref: string;
  onClearSelection: () => void;
  onAdmissionRequired: (reason: string) => void;
}

export interface CheckoutState {
  submitting: boolean;
  confirmingPayment: boolean;
  paymentTimedOut: boolean;
  error: string | null;
  order: OrderResponse | null;
  setError: (message: string | null) => void;
  resetOrder: () => void;
  buy: (seatIds: string[]) => Promise<void>;
  pay: () => Promise<void>;
  checkPaymentStatus: () => Promise<void>;
  cancel: () => Promise<void>;
}

interface PendingAttempt {
  signature: string;
  key: string;
}

export function useCheckout({
  accessToken,
  userRole,
  admissionToken,
  loginHref,
  onClearSelection,
  onAdmissionRequired,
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

  const payment = usePaymentConfirmation({
    accessToken,
    onOrderSettled: setOrder,
    onError: setError,
    onApiError: (err, msg) => handleError(err, msg, false),
  });

  const busy = submitting || payment.starting || payment.confirmingPayment;

  async function buy(seatIds: string[]): Promise<void> {
    if (!accessToken || seatIds.length === 0 || busy) {
      return;
    }
    setSubmitting(true);
    setError(null);
    const idempotencyKey = getIdempotencyKey(seatIds);
    try {
      const created = await createOrder({
        accessToken,
        seatIds,
        idempotencyKey,
        admissionToken,
      });
      pendingAttemptRef.current = null;
      setOrder(created);
      onClearSelection();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        pendingAttemptRef.current = null;
        if (isAdmissionError(err, userRole)) {
          onAdmissionRequired(formatApiError(err));
          return;
        }
      }
      handleError(err, BUY_CONFLICT_MESSAGE, true);
    } finally {
      setSubmitting(false);
    }
  }

  async function pay(): Promise<void> {
    if (!order || busy) {
      return;
    }
    await payment.payOrder(order.id);
  }

  async function checkPaymentStatus(): Promise<void> {
    if (!order || busy) {
      return;
    }
    await payment.checkStatus(order.id);
  }

  async function cancel(): Promise<void> {
    if (!accessToken || !order || busy) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await cancelOrder(accessToken, order.id);
      setOrder(updated);
      router.refresh();
    } catch (err) {
      handleError(err, ORDER_CONFLICT_MESSAGE, false);
    } finally {
      setSubmitting(false);
    }
  }

  function resetOrder(): void {
    payment.reset();
    pendingAttemptRef.current = null;
    setOrder(null);
    setError(null);
    router.refresh();
  }

  return {
    submitting: submitting || payment.starting,
    confirmingPayment: payment.confirmingPayment,
    paymentTimedOut: payment.paymentTimedOut,
    error,
    order,
    setError,
    resetOrder,
    buy,
    pay,
    checkPaymentStatus,
    cancel,
  };
}
