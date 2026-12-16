import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiError, getEvent, getSeats } from "@/lib/api";
import { formatEventDate } from "@/lib/format";
import { SeatPicker } from "@/components/SeatPicker";
import type { EventSummary, Seat } from "@/types/api";
import styles from "./page.module.css";

async function EventDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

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
      <SeatPicker eventId={event.id} seats={seats} />
    </div>
  );
}

export default function EventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p className="muted">Loading event and seats...</p>}>
      <EventDetail params={params} />
    </Suspense>
  );
}
