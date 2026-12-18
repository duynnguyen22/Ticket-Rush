import { ApiTags } from '@nestjs/swagger';
import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { Public } from '../../common/decorators/public.decorator';
import { EventSummaryResponseDto } from './dto/event-summary-response.dto';
import { EventCatalogService } from './event-catalog.service';

/** Public, read-only. Organizer writes live in EventsController. */
@Public()
@ApiTags('events')
@Controller('events')
export class EventCatalogController {
  constructor(
    private readonly catalog: EventCatalogService,
    private readonly config: AppConfigService,
  ) {}

  @Get()
  async list(): Promise<EventSummaryResponseDto[]> {
    const events = await this.catalog.listUpcoming();
    return events.map((event) =>
      EventSummaryResponseDto.from(event, this.config.waitingRoomEnabled),
    );
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EventSummaryResponseDto> {
    return EventSummaryResponseDto.from(
      await this.catalog.getPublished(id),
      this.config.waitingRoomEnabled,
    );
  }
}
