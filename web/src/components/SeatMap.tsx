"use client";

import {
  groupSeats,
  SEAT_STATUS_CLASS,
  seatAriaLabel,
  type SeatDisplayStatus,
} from "@/lib/seat-groups";
import type { Seat } from "@/types/api";
import styles from "./SeatMap.module.css";

interface SeatMapProps {
  seats: Seat[];
  selectedIds: string[];
  onToggle: (seatId: string) => void;
}

function SeatLegend() {
  return (
    <div className={styles.legend} aria-label="Seat status legend">
      <span className={styles.legendItem}>
        <span className={`${styles.swatch} ${styles.available}`} /> Available
      </span>
      <span className={styles.legendItem}>
        <span className={`${styles.swatch} ${styles.selected}`} /> Selected
      </span>
      <span className={styles.legendItem}>
        <span className={`${styles.swatch} ${styles.held}`} /> Held
      </span>
      <span className={styles.legendItem}>
        <span className={`${styles.swatch} ${styles.sold}`} /> Sold
      </span>
    </div>
  );
}

interface SeatButtonProps {
  seat: Seat;
  isSelected: boolean;
  onToggle: (seatId: string) => void;
}

function SeatButton({ seat, isSelected, onToggle }: SeatButtonProps) {
  const isDisabled = seat.status !== "AVAILABLE";
  const displayStatus: SeatDisplayStatus = isSelected ? "SELECTED" : seat.status;
  const stateClass = styles[SEAT_STATUS_CLASS[displayStatus]];

  return (
    <button
      type="button"
      disabled={isDisabled}
      aria-pressed={isSelected}
      aria-label={seatAriaLabel(seat, isSelected)}
      className={`${styles.seat} ${stateClass}`}
      onClick={() => onToggle(seat.id)}
    >
      {seat.seatNumber}
    </button>
  );
}

export function SeatMap({ seats, selectedIds, onToggle }: SeatMapProps) {
  const selectedSet = new Set(selectedIds);
  const sections = groupSeats(seats);

  return (
    <div className={styles.mapPanel}>
      <SeatLegend />

      {sections.length === 0 ? (
        <p className="muted">No seats configured for this event.</p>
      ) : (
        sections.map((group) => (
          <section key={group.section} className={styles.section}>
            <h2 className={styles.sectionTitle}>Section {group.section}</h2>
            <div className={styles.rows}>
              {group.rows.map((row) => (
                <div key={row.rowLabel} className={styles.row}>
                  <span className={styles.rowLabel}>Row {row.rowLabel}</span>
                  <div className={styles.seats}>
                    {row.seats.map((seat) => {
                      const isSelected =
                        seat.status === "AVAILABLE" && selectedSet.has(seat.id);
                      return (
                        <SeatButton
                          key={seat.id}
                          seat={seat}
                          isSelected={isSelected}
                          onToggle={onToggle}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
