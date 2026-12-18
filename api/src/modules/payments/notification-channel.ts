import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const NOTIFICATION_CHANNEL = Symbol('NOTIFICATION_CHANNEL');

interface Ticket {
  orderId: string;
  eventTitle: string;
  seats: { section: string; rowLabel: string; seatNumber: string }[];
  qrDataUrl: string;
}

export interface NotificationChannel {
  send(email: string, ticket: Ticket): Promise<void>;
}

@Injectable()
export class FileNotificationChannel implements NotificationChannel {
  async send(email: string, ticket: Ticket): Promise<void> {
    const directory = join('tmp', 'outbox-mail');
    await mkdir(directory, { recursive: true });
    const destination = join(directory, `${ticket.orderId}.html`);
    const temp = `${destination}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, render(email, ticket), { mode: 0o600 });
      await rename(temp, destination);
    } finally {
      await rm(temp, { force: true });
    }
  }
}

function render(email: string, ticket: Ticket): string {
  const seats = ticket.seats.map((s) =>
    escapeText(`${s.section}-${s.rowLabel}-${s.seatNumber}`),
  );
  return `<!doctype html><meta charset="utf-8"><title>TicketRush e-ticket</title>
    <p>To: ${escapeText(email)}</p><h1>${escapeText(ticket.eventTitle)}</h1>
    <p>Order ${ticket.orderId}</p><p>Seats: ${seats.join(', ')}</p>
    <img alt="Ticket QR code" src="${ticket.qrDataUrl}">`;
}

function escapeText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
