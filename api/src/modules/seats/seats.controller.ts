import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../../generated/prisma/enums';
import { CreateSeatsDto } from './dto/create-seats.dto';
import { SeatsService } from './seats.service';

@ApiTags('seats (organizer)')
@Controller('events/:eventId/seats')
@Roles(UserRole.ORGANIZER, UserRole.ADMIN)
export class SeatsController {
  constructor(private readonly seatsService: SeatsService) {}

  @Post()
  async create(
    @CurrentUser() actor: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: CreateSeatsDto,
  ): Promise<{ created: number }> {
    const created = await this.seatsService.addSeats(actor, eventId, dto.seats);
    return { created };
  }
}
