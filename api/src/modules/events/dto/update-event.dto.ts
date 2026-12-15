import { Type } from 'class-transformer';
import {
  IsDate,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  MinDate,
} from 'class-validator';

/** Venue and organizer are fixed once an event exists. */
export class UpdateEventDto {
  @IsOptional()
  @IsString()
  @Length(1, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  @MinDate(() => new Date(), { message: 'startsAt must be in the future' })
  startsAt?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endsAt?: Date;
}
