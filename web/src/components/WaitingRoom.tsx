"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AdmissionGrant } from "@/lib/admission";
import {
  ApiError,
  formatApiError,
  getEventQueueStatus,
  joinEventQueue,
} from "@/lib/api";
import { clearSession } from "@/lib/session";
import type { QueueStatusResponse } from "@/types/api";
import styles from "./WaitingRoom.module.css";

const QUEUE_POLL_INTERVAL_MS = 2_000;

interface WaitingRoomProps {
  eventId: string;
  accessToken: string | null;
  loginHref: string;
  notice: string | null;
  onAdmitted: (grant: AdmissionGrant) => void;
}

type QueueViewState =
  | { kind: "joining" }
  | { kind: "queued"; position: number }
  | { kind: "error"; message: string };

function toGrant(res: QueueStatusResponse): AdmissionGrant | null {
  if (!res.admitted || !res.admissionToken) {
    return null;
  }
  return { token: res.admissionToken, expiresAt: res.expiresAt };
}

export function WaitingRoom({
  eventId,
  accessToken,
  loginHref,
  notice,
  onAdmitted,
}: WaitingRoomProps) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<QueueViewState>({ kind: "joining" });

  useEffect(() => {
    if (!accessToken) {
      return;
    }
    const token = accessToken;
    let cancelled = false;
    let timerId: number | null = null;

    function handleQueueError(err: unknown, fatal: boolean): void {
      if (cancelled) {
        return;
      }
      if (err instanceof ApiError && err.status === 401) {
        clearSession();
        router.push(loginHref);
        return;
      }
      if (!fatal && (!(err instanceof ApiError) || err.status >= 500)) {
        timerId = window.setTimeout(() => void poll(), QUEUE_POLL_INTERVAL_MS);
        return;
      }
      const message =
        err instanceof ApiError
          ? formatApiError(err)
          : "Unable to connect to the waiting room. Please try again.";
      setView({ kind: "error", message });
    }

    async function poll(): Promise<void> {
      try {
        const status = await getEventQueueStatus(token, eventId);
        if (cancelled) {
          return;
        }
        const grant = toGrant(status);
        if (grant) {
          onAdmitted(grant);
          return;
        }
        setView({ kind: "queued", position: status.position });
        timerId = window.setTimeout(() => void poll(), QUEUE_POLL_INTERVAL_MS);
      } catch (err) {
        handleQueueError(err, false);
      }
    }

    async function join(): Promise<void> {
      try {
        const status = await joinEventQueue(token, eventId);
        if (cancelled) {
          return;
        }
        const grant = toGrant(status);
        if (grant) {
          onAdmitted(grant);
          return;
        }
        setView({ kind: "queued", position: status.position });
        timerId = window.setTimeout(() => void poll(), QUEUE_POLL_INTERVAL_MS);
      } catch (err) {
        handleQueueError(err, true);
      }
    }

    void join();

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [accessToken, attempt, eventId, loginHref, onAdmitted, router]);

  if (!accessToken) {
    return (
      <section className={styles.card} aria-live="polite">
        <h2 className={styles.title}>Waiting room active</h2>
        <p className="muted">
          Log in with a buyer account to join the queue and hold seats for this
          event.
        </p>
        <div className={styles.actions}>
          <Link href={loginHref} className="btn btn-primary">
            Log in to join waiting room
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card} aria-live="polite">
      <h2 className={styles.title}>You&apos;re in the waiting room</h2>
      {notice ? <p className={styles.notice}>{notice}</p> : null}

      {view.kind === "joining" ? (
        <div className={styles.statusRow}>
          <span className={styles.spinner} aria-hidden="true" />
          <span>Joining the queue&hellip;</span>
        </div>
      ) : null}

      {view.kind === "queued" ? (
        <>
          <div className={styles.positionBox}>
            <span className={styles.positionLabel}>Queue position</span>
            <strong className={styles.positionNumber}>#{view.position}</strong>
          </div>
          <p className="muted">
            Holding your place &mdash; checking automatically every 2 seconds.
            You&apos;ll enter the seat map as soon as it&apos;s your turn.
          </p>
        </>
      ) : null}

      {view.kind === "error" ? (
        <>
          <div className="alert alert-error" role="alert">
            {view.message}
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setView({ kind: "joining" });
                setAttempt((prev) => prev + 1);
              }}
            >
              Join waiting room
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
