import { formatVnd } from "@/lib/format";
import type { Seat, SeatStatus } from "@/types/api";

export interface RowGroup {
  rowLabel: string;
  seats: Seat[];
}

export interface SectionGroup {
  section: string;
  rows: RowGroup[];
}

export type SeatDisplayStatus = SeatStatus | "SELECTED";

export const SEAT_STATUS_CLASS: Record<SeatDisplayStatus, string> = {
  AVAILABLE: "available",
  SELECTED: "selected",
  HELD: "held",
  SOLD: "sold",
};

function getOrCreateRowMap(
  sectionMap: Map<string, Map<string, Seat[]>>,
  section: string,
): Map<string, Seat[]> {
  const existing = sectionMap.get(section);
  if (existing) {
    return existing;
  }
  const created = new Map<string, Seat[]>();
  sectionMap.set(section, created);
  return created;
}

export function groupSeats(seats: Seat[]): SectionGroup[] {
  const sectionMap = new Map<string, Map<string, Seat[]>>();
  for (const seat of seats) {
    const rowMap = getOrCreateRowMap(sectionMap, seat.section);
    const rowSeats = rowMap.get(seat.rowLabel);
    if (rowSeats) {
      rowSeats.push(seat);
    } else {
      rowMap.set(seat.rowLabel, [seat]);
    }
  }
  return Array.from(sectionMap.entries()).map(([section, rowMap]) => ({
    section,
    rows: Array.from(rowMap.entries()).map(([rowLabel, rowSeats]) => ({
      rowLabel,
      seats: rowSeats,
    })),
  }));
}

export function seatAriaLabel(seat: Seat, isSelected: boolean): string {
  const statusText = isSelected ? "selected" : seat.status.toLowerCase();
  return `Section ${seat.section}, row ${seat.rowLabel}, seat ${seat.seatNumber}, ${formatVnd(seat.price)}, ${statusText}`;
}
