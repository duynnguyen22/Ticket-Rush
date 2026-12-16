import { ApiTags } from '@nestjs/swagger';
import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { SeatResponseDto } from './dto/seat-response.dto';
import { SeatsService } from './seats.service';

/** Public seat grid. Organizer seat writes live in SeatsController. */
@Public()
@ApiTags('seats')
@Controller('events/:eventId/seats')
export class SeatMapController {
  constructor(private readonly seatsService: SeatsService) {}

  @Get()
  async list(
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ): Promise<SeatResponseDto[]> {
    const seats = await this.seatsService.getSeatMap(eventId);
    return seats.map((seat) => SeatResponseDto.from(seat));
  }
}
