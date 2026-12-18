import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../../generated/prisma/enums';
import { EventCatalogService } from '../events/event-catalog.service';
import { QueueResponseDto } from './queue-response.dto';
import { WaitingRoomService } from './waiting-room.service';

@ApiTags('waiting room')
@Controller('events/:id/queue')
@Roles(UserRole.BUYER)
export class WaitingRoomController {
  constructor(
    private readonly room: WaitingRoomService,
    private readonly catalog: EventCatalogService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async join(
    @CurrentUser() buyer: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<QueueResponseDto> {
    const event = await this.catalog.getPublished(id);
    return this.room.status(event.id, buyer.id, 'join');
  }

  @Get()
  poll(
    @CurrentUser() buyer: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<QueueResponseDto> {
    return this.room.status(id.toLowerCase(), buyer.id, 'poll');
  }
}
