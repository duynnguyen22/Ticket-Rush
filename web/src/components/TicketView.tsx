"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, formatApiError, getOrderTicket } from "@/lib/api";
import { clearSession, useSession } from "@/lib/session";
import type { TicketResponse, TicketSeat } from "@/types/api";
import styles from "./TicketView.module.css";

interface TicketViewProps {
  orderId: string;
}

type TicketLoadState =
  | { kind: "loading" }
  | { kind: "ready"; ticket: TicketResponse }
  | { kind: "error"; message: string; retryable: boolean };

function formatTicketSeat(seat: TicketSeat): string {
  const row = seat.rowLabel ?? seat.row ?? "";
  const num =
    seat.seatNumber ?? (seat.number !== undefined ? String(seat.number) : "");
  return `Section ${seat.section}, Row ${row}, Seat ${num}`;
}

function ticketSeatKey(seat: TicketSeat, index: number): string {
  const row = seat.rowLabel ?? seat.row ?? "";
  const num =
    seat.seatNumber ?? (seat.number !== undefined ? String(seat.number) : "");
  return `${seat.section}-${row}-${num}-${index}`;
}

export function TicketView({ orderId }: TicketViewProps) {
  const router = useRouter();
  const session = useSession();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<TicketLoadState>({ kind: "loading" });

  const loginHref = `/login?next=${encodeURIComponent(`/orders/${orderId}/ticket`)}`;

  useEffect(() => {
    if (!session) {
      return;
    }
    const token = session.accessToken;
    let cancelled = false;

    async function loadTicket(): Promise<void> {
      try {
        const ticket = await getOrderTicket(token, orderId);
        if (!cancelled) {
          setState({ kind: "ready", ticket });
        }
      } catch (err) {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          clearSession();
          router.push(loginHref);
          return;
        }
        if (err instanceof ApiError) {
          setState({
            kind: "error",
            message: formatApiError(err),
            retryable: err.status === 409 || err.status >= 500,
          });
          return;
        }
        setState({
          kind: "error",
          message: "Unable to load your e-ticket right now. Please try again.",
          retryable: true,
        });
      }
    }

    void loadTicket();
    return () => {
      cancelled = true;
    };
  }, [attempt, loginHref, orderId, router, session]);

  if (!session) {
    return (
      <section className={styles.noticeCard}>
        <h1>Sign in to view your e-ticket</h1>
        <p className="muted">
          Log in with the buyer account that purchased this order.
        </p>
        <div className={styles.actions}>
          <Link href={loginHref} className="btn btn-primary">
            Log in
          </Link>
          <Link href="/" className="btn btn-secondary">
            Browse events
          </Link>
        </div>
      </section>
    );
  }

  if (state.kind === "loading") {
    return <p className="muted">Loading your e-ticket&hellip;</p>;
  }

  if (state.kind === "error") {
    return (
      <section className={styles.noticeCard}>
        <h1>E-ticket unavailable</h1>
        <div className="alert alert-error" role="alert">
          {state.message}
        </div>
        <div className={styles.actions}>
          {state.retryable ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setState({ kind: "loading" });
                setAttempt((prev) => prev + 1);
              }}
            >
              Try again
            </button>
          ) : null}
          <Link href="/" className="btn btn-secondary">
            Browse events
          </Link>
        </div>
      </section>
    );
  }

  const { ticket } = state;

  return (
    <div className={styles.page}>
      <article className={styles.ticket}>
        <header className={styles.header}>
          <span className={styles.badge}>E-Ticket</span>
          <h1 className={styles.eventTitle}>{ticket.eventTitle}</h1>
          <p className={styles.orderId}>
            Order ID: <code>{ticket.orderId}</code>
          </p>
        </header>

        <div className={styles.body}>
          <div className={styles.details}>
            <h2 className={styles.sectionHeading}>Seats</h2>
            <ul className={styles.seatList}>
              {ticket.seats.map((seat, index) => (
                <li key={ticketSeatKey(seat, index)} className={styles.seatItem}>
                  {formatTicketSeat(seat)}
                </li>
              ))}
            </ul>
            <p className={styles.instructions}>
              Present this QR code at the venue entrance for admission.
            </p>
          </div>

          <div className={styles.qrWrapper}>
            <Image
              src={ticket.qrDataUrl}
              alt={`QR code for order ${ticket.orderId}`}
              width={220}
              height={220}
              unoptimized
              className={styles.qrImage}
            />
          </div>
        </div>
      </article>

      <div className={styles.actions}>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => window.print()}
        >
          Print ticket
        </button>
        <Link href="/" className="btn btn-secondary">
          Browse more events
        </Link>
      </div>
    </div>
  );
}
