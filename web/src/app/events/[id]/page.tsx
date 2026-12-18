import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiError, getEvent, getSeats } from "@/lib/api";
import { formatEventDate } from "@/lib/format";
import { SeatPicker } from "@/components/SeatPicker";
import type { EventSummary, Seat } from "@/types/api";
import styles from "./page.module.css";

function isQueueFlagEnabled(raw: string | string[] | undefined): boolean {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value === "1" || value === "true";
}

async function EventDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ queue?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);

  let event: EventSummary;
  let seats: Seat[];
  try {
    [event, seats] = await Promise.all([getEvent(id), getSeats(id)]);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      notFound();
    }
    return (
      <div className="alert alert-error" role="alert">
        Unable to load this event right now. Please try again in a moment.
      </div>
    );
  }

  const queueMode =
    isQueueFlagEnabled(query.queue) ||
    event.waitingRoomEnabled === true ||
    process.env.NEXT_PUBLIC_WAITING_ROOM_ENABLED === "true";

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={`muted ${styles.backLink}`}>
          &larr; All events
        </Link>
        <h1 className={styles.title}>{event.title}</h1>
        <p className="muted">
          {event.venueName}, {event.venueCity} &middot;{" "}
          {formatEventDate(event.startsAt)}
        </p>
        {event.description ? <p>{event.description}</p> : null}
      </header>
      <SeatPicker eventId={event.id} seats={seats} queueMode={queueMode} />
    </div>
  );
}

export default function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ queue?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<p className="muted">Loading event and seats...</p>}>
      <EventDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}
