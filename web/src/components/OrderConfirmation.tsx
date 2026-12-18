"use client";

import Link from "next/link";
import { formatCountdown, useCountdown } from "@/lib/countdown";
import { formatHoldTime, formatVnd } from "@/lib/format";
import type { OrderItem, OrderResponse } from "@/types/api";
import styles from "./OrderConfirmation.module.css";

interface OrderConfirmationProps {
  order: OrderResponse;
  submitting: boolean;
  confirmingPayment: boolean;
  paymentTimedOut: boolean;
  error: string | null;
  onPay: () => void;
  onCheckStatus: () => void;
  onCancel: () => void;
  onBack: () => void;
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
  confirmingPayment,
  paymentTimedOut,
  error,
  onPay,
  onCheckStatus,
  onCancel,
  onBack,
}: OrderConfirmationProps) {
  const remainingMs = useCountdown(
    order.status === "PENDING" ? order.expiresAt : null,
  );
  const busy = submitting || confirmingPayment;

  if (order.status === "CANCELLED") {
    return (
      <OrderNotice
        title="Hold cancelled"
        message={`Your seat hold for order ${order.id} was cancelled and the seats have been released.`}
        onBack={onBack}
      />
    );
  }

  if (
    order.status === "EXPIRED" ||
    (order.status === "PENDING" && !confirmingPayment && remainingMs <= 0)
  ) {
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

        {confirmingPayment ? (
          <div className={styles.confirmingBox} aria-live="polite">
            <span className={styles.spinner} aria-hidden="true" />
            <span>Confirming payment&hellip;</span>
          </div>
        ) : null}

        {error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : null}

        <div className={styles.confirmationActions}>
          {paymentTimedOut ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={onCheckStatus}
            >
              Check payment status
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={onPay}
            >
              {confirmingPayment
                ? "Confirming payment..."
                : submitting
                  ? "Starting payment..."
                  : "Pay now"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel hold
          </button>
        </div>
      </div>
    );
  }

  const ticketHref = `/orders/${encodeURIComponent(order.id)}/ticket`;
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
        <Link href={ticketHref} className="btn btn-primary">
          View e-ticket
        </Link>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          Back to seat map
        </button>
      </div>
    </div>
  );
}
