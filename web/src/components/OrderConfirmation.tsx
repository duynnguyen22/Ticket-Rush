"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatHoldTime, formatVnd } from "@/lib/format";
import type { OrderItem, OrderResponse } from "@/types/api";
import styles from "./OrderConfirmation.module.css";

interface OrderConfirmationProps {
  order: OrderResponse;
  submitting: boolean;
  error: string | null;
  onPay: () => void;
  onCancel: () => void;
  onBack: () => void;
}

function getRemainingMs(expiresAt: string | null): number {
  if (!expiresAt) {
    return 0;
  }
  const target = new Date(expiresAt).getTime();
  if (Number.isNaN(target)) {
    return 0;
  }
  return Math.max(0, target - Date.now());
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function useCountdown(expiresAt: string | null): number {
  const [remainingMs, setRemainingMs] = useState(() =>
    getRemainingMs(expiresAt),
  );

  useEffect(() => {
    if (!expiresAt) {
      return;
    }
    const id = window.setInterval(() => {
      const next = getRemainingMs(expiresAt);
      setRemainingMs(next);
      if (next <= 0) {
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  return remainingMs;
}

function OrderItemsList({ items }: { items: OrderItem[] }) {
  return (
    <ul className={styles.orderList}>
      {items.map((item) => (
        <li key={item.seatId}>
          Section {item.section}, Row {item.rowLabel}, Seat {item.seatNumber}{" "}
          &mdash; {formatVnd(item.unitPrice)}
        </li>
      ))}
    </ul>
  );
}

function OrderNotice({
  title,
  message,
  onBack,
}: {
  title: string;
  message: string;
  onBack: () => void;
}) {
  return (
    <div
      className={`alert ${styles.notice} ${styles.confirmation}`}
      role="status"
    >
      <h2>{title}</h2>
      <p>{message}</p>
      <div className={styles.confirmationActions}>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          Back to seat map
        </button>
      </div>
    </div>
  );
}

export function OrderConfirmation({
  order,
  submitting,
  error,
  onPay,
  onCancel,
  onBack,
}: OrderConfirmationProps) {
  const remainingMs = useCountdown(
    order.status === "PENDING" ? order.expiresAt : null,
  );

  if (order.status === "CANCELLED") {
    return (
      <OrderNotice
        title="Hold cancelled"
        message={`Your seat hold for order ${order.id} was cancelled and the seats have been released.`}
        onBack={onBack}
      />
    );
  }

  if (order.status === "EXPIRED" || (order.status === "PENDING" && remainingMs <= 0)) {
    return (
      <OrderNotice
        title="Hold expired"
        message="Your seat hold has expired and the seats have been released."
        onBack={onBack}
      />
    );
  }

  if (order.status === "PENDING") {
    const holdUntil = order.expiresAt ? formatHoldTime(order.expiresAt) : "";
    return (
      <div
        className={`alert ${styles.hold} ${styles.confirmation}`}
        role="status"
      >
        <h2>Seats held until {holdUntil}</h2>
        <p className={styles.countdown}>
          Time remaining: <strong>{formatCountdown(remainingMs)}</strong>
        </p>
        <p>
          Order ID: <strong>{order.id}</strong>
        </p>
        <OrderItemsList items={order.items} />
        <p className={styles.orderTotal}>
          Total: <strong>{formatVnd(order.totalAmount)}</strong>
        </p>
        {error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : null}
        <div className={styles.confirmationActions}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={submitting}
            onClick={onPay}
          >
            {submitting ? "Processing..." : "Pay now"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={submitting}
            onClick={onCancel}
          >
            Cancel hold
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`alert alert-success ${styles.confirmation}`} role="status">
      <h2>Order confirmed ({order.status})</h2>
      <p>
        Order ID: <strong>{order.id}</strong>
      </p>
      <OrderItemsList items={order.items} />
      <p className={styles.orderTotal}>
        Total paid: <strong>{formatVnd(order.totalAmount)}</strong>
      </p>
      <div className={styles.confirmationActions}>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          Back to seat map
        </button>
        <Link href="/" className="btn btn-primary">
          Browse more events
        </Link>
      </div>
    </div>
  );
}
