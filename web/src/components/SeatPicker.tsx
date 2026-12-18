"use client";

import { useCallback, useState } from "react";
import { AdmissionBanner } from "@/components/AdmissionBanner";
import { OrderConfirmation } from "@/components/OrderConfirmation";
import { SeatMap } from "@/components/SeatMap";
import { SelectionSummary } from "@/components/SelectionSummary";
import { WaitingRoom } from "@/components/WaitingRoom";
import {
  type AdmissionGrant,
  clearAdmissionGrant,
  isGrantExpired,
  saveAdmissionGrant,
  useAdmissionGrant,
} from "@/lib/admission";
import { useSession } from "@/lib/session";
import { useCheckout } from "@/lib/use-checkout";
import type { Seat } from "@/types/api";
import styles from "./SeatPicker.module.css";

const MAX_SEATS = 10;

interface SeatPickerProps {
  eventId: string;
  seats: Seat[];
  queueMode?: boolean;
}

export function SeatPicker({
  eventId,
  seats,
  queueMode = false,
}: SeatPickerProps) {
  const session = useSession();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [waitingRoomOpen, setWaitingRoomOpen] = useState(false);
  const [waitingRoomNotice, setWaitingRoomNotice] = useState<string | null>(
    null,
  );
  const eventPath = queueMode
    ? `/events/${eventId}?queue=1`
    : `/events/${eventId}`;
  const loginHref = `/login?next=${encodeURIComponent(eventPath)}`;

  const admissionGrant = useAdmissionGrant(eventId, session?.user.id ?? null);
  const activeAdmissionToken =
    admissionGrant && !isGrantExpired(admissionGrant)
      ? admissionGrant.token
      : null;

  const handleClearSelection = useCallback(() => setSelectedIds([]), []);
  const handleAdmissionRequired = useCallback(
    (reason: string) => {
      clearAdmissionGrant(eventId);
      setWaitingRoomNotice(reason);
      setWaitingRoomOpen(true);
    },
    [eventId],
  );
  const handleAdmitted = useCallback(
    (grant: AdmissionGrant) => {
      if (!session) {
        return;
      }
      saveAdmissionGrant(eventId, session.user.id, grant);
      setWaitingRoomOpen(false);
      setWaitingRoomNotice(null);
    },
    [eventId, session],
  );
  const handleRejoin = useCallback(() => {
    clearAdmissionGrant(eventId);
    setWaitingRoomNotice(null);
    setWaitingRoomOpen(true);
  }, [eventId]);

  const checkout = useCheckout({
    accessToken: session?.accessToken ?? null,
    userRole: session?.user.role ?? null,
    admissionToken: activeAdmissionToken,
    loginHref,
    onClearSelection: handleClearSelection,
    onAdmissionRequired: handleAdmissionRequired,
  });

  const selectedSet = new Set(selectedIds);
  const selectedSeats = seats.filter(
    (s) => selectedSet.has(s.id) && s.status === "AVAILABLE",
  );
  const totalAmount = selectedSeats.reduce((sum, s) => sum + s.price, 0);

  function toggleSeat(seatId: string): void {
    if (selectedIds.includes(seatId)) {
      checkout.setError(null);
      setSelectedIds(selectedIds.filter((id) => id !== seatId));
      return;
    }
    if (selectedIds.length >= MAX_SEATS) {
      checkout.setError(`You can select up to ${MAX_SEATS} seats per order.`);
      return;
    }
    checkout.setError(null);
    setSelectedIds([...selectedIds, seatId]);
  }

  if (checkout.order) {
    return (
      <OrderConfirmation
        key={checkout.order.id}
        order={checkout.order}
        submitting={checkout.submitting}
        confirmingPayment={checkout.confirmingPayment}
        paymentTimedOut={checkout.paymentTimedOut}
        error={checkout.error}
        onPay={() => void checkout.pay()}
        onCheckStatus={() => void checkout.checkPaymentStatus()}
        onCancel={() => void checkout.cancel()}
        onBack={checkout.resetOrder}
      />
    );
  }

  const showWaitingRoom =
    waitingRoomOpen || (queueMode && !activeAdmissionToken);
  if (showWaitingRoom) {
    return (
      <WaitingRoom
        eventId={eventId}
        accessToken={session?.accessToken ?? null}
        loginHref={loginHref}
        notice={waitingRoomNotice}
        onAdmitted={handleAdmitted}
      />
    );
  }

  return (
    <div className={styles.container}>
      {admissionGrant ? (
        <AdmissionBanner
          key={`${admissionGrant.token}-${admissionGrant.expiresAt ?? ""}`}
          grant={admissionGrant}
          onRejoin={handleRejoin}
        />
      ) : null}
      <div className={styles.layout}>
        <SeatMap
          seats={seats}
          selectedIds={selectedIds}
          onToggle={toggleSeat}
        />
        <SelectionSummary
          selectedSeats={selectedSeats}
          maxSeats={MAX_SEATS}
          totalAmount={totalAmount}
          error={checkout.error}
          submitting={checkout.submitting}
          isAuthenticated={session !== null}
          loginHref={loginHref}
          onBuy={() => void checkout.buy(selectedSeats.map((s) => s.id))}
        />
      </div>
    </div>
  );
}
