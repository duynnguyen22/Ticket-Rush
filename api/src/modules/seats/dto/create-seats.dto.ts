import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class SeatInputDto {
  @IsString()
  @Length(1, 50)
  section!: string;

  @IsString()
  @Length(1, 10)
  rowLabel!: string;

  @IsString()
  @Length(1, 10)
  seatNumber!: string;

  /** Smallest currency unit (VND): 500000 = 500,000 VND. */
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  price!: number;
}

export class CreateSeatsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => SeatInputDto)
  seats!: SeatInputDto[];
}
