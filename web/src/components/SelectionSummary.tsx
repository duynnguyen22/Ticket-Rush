"use client";

import Link from "next/link";
import { formatVnd } from "@/lib/format";
import type { Seat } from "@/types/api";
import styles from "./SelectionSummary.module.css";

interface SelectionSummaryProps {
  selectedSeats: Seat[];
  maxSeats: number;
  totalAmount: number;
  error: string | null;
  submitting: boolean;
  isAuthenticated: boolean;
  loginHref: string;
  onBuy: () => void;
}

export function SelectionSummary({
  selectedSeats,
  maxSeats,
  totalAmount,
  error,
  submitting,
  isAuthenticated,
  loginHref,
  onBuy,
}: SelectionSummaryProps) {
  const buyLabel =
    selectedSeats.length === 1
      ? "Buy 1 seat"
      : `Buy ${selectedSeats.length} seats`;

  return (
    <aside className={styles.summary}>
      <h2>Your selection</h2>
      <p className="muted">
        {selectedSeats.length} / {maxSeats} seats selected
      </p>

      {selectedSeats.length > 0 ? (
        <ul className={styles.selectedList}>
          {selectedSeats.map((seat) => (
            <li key={seat.id} className={styles.selectedItem}>
              <span>
                Sec {seat.section} &middot; Row {seat.rowLabel} &middot; Seat{" "}
                {seat.seatNumber}
              </span>
              <span>{formatVnd(seat.price)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Click available seats on the map to select them.</p>
      )}

      <div className={styles.totalRow}>
        <span>Total</span>
        <strong>{formatVnd(totalAmount)}</strong>
      </div>

      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : null}

      {isAuthenticated ? (
        <button
          type="button"
          className="btn btn-primary"
          disabled={selectedSeats.length === 0 || submitting}
          onClick={onBuy}
        >
          {submitting ? "Processing..." : buyLabel}
        </button>
      ) : (
        <Link href={loginHref} className="btn btn-primary">
          Log in to buy tickets
        </Link>
      )}
    </aside>
  );
}
