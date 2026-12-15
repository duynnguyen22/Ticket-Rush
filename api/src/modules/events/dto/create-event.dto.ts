import { Type } from 'class-transformer';
import {
  IsDate,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  MinDate,
} from 'class-validator';

export class CreateEventDto {
  @IsUUID()
  venueId!: string;

  @IsString()
  @Length(1, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  /** ISO 8601 with a timezone, e.g. 2027-01-15T19:00:00+07:00 */
  @Type(() => Date)
  @IsDate()
  @MinDate(() => new Date(), { message: 'startsAt must be in the future' })
  startsAt!: Date;

  @Type(() => Date)
  @IsDate()
  endsAt!: Date;
}
