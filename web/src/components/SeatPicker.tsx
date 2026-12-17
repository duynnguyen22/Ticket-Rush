"use client";

import { useState } from "react";
import { OrderConfirmation } from "@/components/OrderConfirmation";
import { SeatMap } from "@/components/SeatMap";
import { SelectionSummary } from "@/components/SelectionSummary";
import { useSession } from "@/lib/session";
import { useCheckout } from "@/lib/use-checkout";
import type { Seat } from "@/types/api";
import styles from "./SeatPicker.module.css";

const MAX_SEATS = 10;

interface SeatPickerProps {
  eventId: string;
  seats: Seat[];
}

export function SeatPicker({ eventId, seats }: SeatPickerProps) {
  const session = useSession();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const loginHref = `/login?next=${encodeURIComponent(`/events/${eventId}`)}`;

  const { submitting, error, order, setError, resetOrder, buy, pay, cancel } =
    useCheckout({
      accessToken: session?.accessToken ?? null,
      loginHref,
      onClearSelection: () => setSelectedIds([]),
    });

  const selectedSet = new Set(selectedIds);
  const selectedSeats = seats.filter(
    (s) => selectedSet.has(s.id) && s.status === "AVAILABLE",
  );
  const totalAmount = selectedSeats.reduce((sum, s) => sum + s.price, 0);

  function toggleSeat(seatId: string): void {
    if (selectedIds.includes(seatId)) {
      setError(null);
      setSelectedIds(selectedIds.filter((id) => id !== seatId));
      return;
    }
    if (selectedIds.length >= MAX_SEATS) {
      setError(`You can select up to ${MAX_SEATS} seats per order.`);
      return;
    }
    setError(null);
    setSelectedIds([...selectedIds, seatId]);
  }

  if (order) {
    return (
      <OrderConfirmation
        key={order.id}
        order={order}
        submitting={submitting}
        error={error}
        onPay={() => void pay()}
        onCancel={() => void cancel()}
        onBack={resetOrder}
      />
    );
  }

  return (
    <div className={styles.layout}>
      <SeatMap seats={seats} selectedIds={selectedIds} onToggle={toggleSeat} />
      <SelectionSummary
        selectedSeats={selectedSeats}
        maxSeats={MAX_SEATS}
        totalAmount={totalAmount}
        error={error}
        submitting={submitting}
        isAuthenticated={session !== null}
        loginHref={loginHref}
        onBuy={() => void buy(selectedSeats.map((s) => s.id))}
      />
    </div>
  );
}
