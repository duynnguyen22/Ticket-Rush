class TicketSeatDto {
  section!: string;
  rowLabel!: string;
  seatNumber!: string;
}

export class TicketResponseDto {
  orderId!: string;
  eventTitle!: string;
  seats!: TicketSeatDto[];
  qrDataUrl!: string;
}
