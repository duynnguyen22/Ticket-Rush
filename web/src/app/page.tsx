import { Suspense } from "react";
import Link from "next/link";
import { getEvents } from "@/lib/api";
import { formatEventDate } from "@/lib/format";
import type { EventSummary } from "@/types/api";
import styles from "./page.module.css";

function EventCard({ event }: { event: EventSummary }) {
  const seatLabel =
    event.availableSeats === 1
      ? "1 seat available"
      : `${event.availableSeats} seats available`;

  return (
    <Link href={`/events/${event.id}`} className={styles.card}>
      <div className={styles.cardBody}>
        <h2 className={styles.cardTitle}>{event.title}</h2>
        <p className={styles.cardMeta}>
          {event.venueName}, {event.venueCity}
        </p>
        <p className={styles.cardDate}>{formatEventDate(event.startsAt)}</p>
      </div>
      <div className={styles.cardFooter}>
        <span
          className={
            event.availableSeats > 0 ? styles.seatsOpen : styles.seatsSoldOut
          }
        >
          {event.availableSeats > 0 ? seatLabel : "Sold out"}
        </span>
        <span className={styles.cardAction}>Select seats &rarr;</span>
      </div>
    </Link>
  );
}

async function EventList() {
  let events: EventSummary[];
  try {
    events = await getEvents();
  } catch {
    return (
      <div className="alert alert-error" role="alert">
        Unable to load events right now. Please try again in a moment.
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className={styles.empty}>
        <p>No upcoming events right now.</p>
        <p className="muted">Check back soon for new ticket drops.</p>
      </div>
    );
  }

  return (
    <div className={styles.grid}>
      {events.map((event) => (
        <EventCard key={event.id} event={event} />
      ))}
    </div>
  );
}

export default function HomePage() {
  return (
    <section className={styles.page}>
      <div className={styles.heading}>
        <h1>Upcoming Events</h1>
        <p className="muted">Choose an event to pick your seats.</p>
      </div>
      <Suspense fallback={<p className="muted">Loading events...</p>}>
        <EventList />
      </Suspense>
    </section>
  );
}
