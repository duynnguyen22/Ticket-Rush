"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPayment } from "@/lib/api";
import {
  ORDER_CONFLICT_MESSAGE,
  PAYMENT_TIMEOUT_MESSAGE,
} from "@/lib/checkout-helpers";
import { pollOrderUntilSettled } from "@/lib/payment-polling";
import type { OrderResponse } from "@/types/api";

interface UsePaymentConfirmationOptions {
  accessToken: string | null;
  onOrderSettled: (order: OrderResponse) => void;
  onError: (message: string | null) => void;
  onApiError: (err: unknown, conflictMessage: string) => void;
}

export interface PaymentConfirmationControls {
  starting: boolean;
  confirmingPayment: boolean;
  paymentTimedOut: boolean;
  payOrder: (orderId: string) => Promise<void>;
  checkStatus: (orderId: string) => Promise<void>;
  reset: () => void;
}

export function usePaymentConfirmation({
  accessToken,
  onOrderSettled,
  onError,
  onApiError,
}: UsePaymentConfirmationOptions): PaymentConfirmationControls {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [paymentTimedOut, setPaymentTimedOut] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function pollPayment(token: string, orderId: string): Promise<void> {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setConfirmingPayment(true);
    setPaymentTimedOut(false);
    onError(null);

    try {
      const result = await pollOrderUntilSettled({
        accessToken: token,
        orderId,
        signal: controller.signal,
      });
      if (result.kind === "aborted") {
        return;
      }
      if (result.kind === "timeout") {
        setPaymentTimedOut(true);
        onError(PAYMENT_TIMEOUT_MESSAGE);
        return;
      }
      onOrderSettled(result.order);
      if (result.order.status === "PAID") {
        router.push(`/orders/${encodeURIComponent(result.order.id)}/ticket`);
        return;
      }
      router.refresh();
    } catch (err) {
      onApiError(err, ORDER_CONFLICT_MESSAGE);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setConfirmingPayment(false);
    }
  }

  async function payOrder(orderId: string): Promise<void> {
    if (!accessToken || starting || confirmingPayment) {
      return;
    }
    setStarting(true);
    setPaymentTimedOut(false);
    onError(null);
    try {
      const payment = await createPayment(accessToken, orderId);
      if (payment.status === "FAILED") {
        onError("Payment failed. Please try again.");
        return;
      }
    } catch (err) {
      onApiError(err, ORDER_CONFLICT_MESSAGE);
      return;
    } finally {
      setStarting(false);
    }
    await pollPayment(accessToken, orderId);
  }

  async function checkStatus(orderId: string): Promise<void> {
    if (!accessToken || starting || confirmingPayment) {
      return;
    }
    await pollPayment(accessToken, orderId);
  }

  function reset(): void {
    abortRef.current?.abort();
    setStarting(false);
    setConfirmingPayment(false);
    setPaymentTimedOut(false);
  }

  return {
    starting,
    confirmingPayment,
    paymentTimedOut,
    payOrder,
    checkStatus,
    reset,
  };
}
