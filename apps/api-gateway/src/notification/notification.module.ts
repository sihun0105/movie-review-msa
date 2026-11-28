import { Module } from '@nestjs/common';
import { PrismaModule } from '@app/prisma';
import { NotificationService } from './notification.service';
import { NotificationController } from './notification.controller';
import { MovieMatchAlertController } from './movie-match-alert.controller';
import { MovieMatchAlertService } from './movie-match-alert.service';

@Module({
  imports: [PrismaModule],
  controllers: [NotificationController, MovieMatchAlertController],
  providers: [NotificationService, MovieMatchAlertService],
})
export class NotificationModule {}
