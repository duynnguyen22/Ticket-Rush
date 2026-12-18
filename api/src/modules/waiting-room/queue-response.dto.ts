import { ApiProperty } from '@nestjs/swagger';

export class QueueResponseDto {
  /** One-based while queued. Zero before joining or once admitted. */
  position!: number;
  admitted!: boolean;
  @ApiProperty({ type: String, nullable: true })
  admissionToken!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  expiresAt!: string | null;
}
