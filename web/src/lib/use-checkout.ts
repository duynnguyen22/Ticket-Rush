"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, createOrder } from "@/lib/api";
import { clearSession } from "@/lib/session";
import type { OrderResponse } from "@/types/api";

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
}

type CheckoutErrorAction =
  | { kind: "unauthorized" }
  | { kind: "conflict"; message: string }
  | { kind: "message"; message: string };

function mapCheckoutError(err: unknown): CheckoutErrorAction {
  if (!(err instanceof ApiError)) {
    return {
      kind: "message",
      message: "Could not complete your order. Please try again.",
    };
  }
  if (err.status === 409) {
    return {
      kind: "conflict",
      message: "One of these seats was just taken. The map has been refreshed.",
    };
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

export function useCheckout({
  accessToken,
  loginHref,
  onClearSelection,
}: UseCheckoutOptions): CheckoutState {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderResponse | null>(null);

  async function buy(seatIds: string[]): Promise<void> {
    if (!accessToken || seatIds.length === 0 || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await createOrder(accessToken, seatIds);
      setOrder(created);
      onClearSelection();
      router.refresh();
    } catch (err) {
      const action = mapCheckoutError(err);
      if (action.kind === "unauthorized") {
        clearSession();
        router.push(loginHref);
      } else if (action.kind === "conflict") {
        setError(action.message);
        onClearSelection();
        router.refresh();
      } else {
        setError(action.message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return {
    submitting,
    error,
    order,
    setError,
    resetOrder: () => setOrder(null),
    buy,
  };
}
