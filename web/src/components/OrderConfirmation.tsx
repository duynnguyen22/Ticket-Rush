"use client";

import Link from "next/link";
import { formatVnd } from "@/lib/format";
import type { OrderResponse } from "@/types/api";
import styles from "./OrderConfirmation.module.css";

interface OrderConfirmationProps {
  order: OrderResponse;
  onBack: () => void;
}

export function OrderConfirmation({ order, onBack }: OrderConfirmationProps) {
  return (
    <div className={`alert alert-success ${styles.confirmation}`} role="status">
      <h2>Order confirmed ({order.status})</h2>
      <p>
        Order ID: <strong>{order.id}</strong>
      </p>
      <ul className={styles.orderList}>
        {order.items.map((item) => (
          <li key={item.seatId}>
            Section {item.section}, Row {item.rowLabel}, Seat {item.seatNumber}{" "}
            &mdash; {formatVnd(item.unitPrice)}
          </li>
        ))}
      </ul>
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
