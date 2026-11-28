import {
  BadRequestException,
  Controller, Delete, Get, Param, ParseIntPipe, Put, Req, UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '@app/common/guards/jwtauth/jwtauth.guard';
import { MovieMatchAlertService } from './movie-match-alert.service';

function movieCode(value: number) {
  if (value < 1 || value > 2_147_483_647) {
    throw new BadRequestException('Invalid movie code');
  }
  return value;
}

@Controller('notifications/movie-alerts')
@UseGuards(JwtAuthGuard)
export class MovieMatchAlertController {
  constructor(private readonly alerts: MovieMatchAlertService) {}

  @Get(':movieCd')
  get(@Req() req, @Param('movieCd', ParseIntPipe) movieCd: number) {
    return this.alerts.get(req.user.userId, movieCode(movieCd));
  }

  @Put(':movieCd')
  subscribe(@Req() req, @Param('movieCd', ParseIntPipe) movieCd: number) {
    return this.alerts.subscribe(req.user.userId, movieCode(movieCd));
  }

  @Delete(':movieCd')
  unsubscribe(@Req() req, @Param('movieCd', ParseIntPipe) movieCd: number) {
    return this.alerts.unsubscribe(req.user.userId, movieCode(movieCd));
  }
}
