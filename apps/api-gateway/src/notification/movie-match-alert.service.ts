import { Injectable, NotFoundException } from '@nestjs/common';
import { MySQLPrismaService } from '@app/prisma';

@Injectable()
export class MovieMatchAlertService {
  constructor(private readonly prisma: MySQLPrismaService) {}

  async get(userId: number, movieCd: number) {
    const alert = await this.prisma.movieMatchAlert.findUnique({
      where: { userId_movieCd: { userId, movieCd } },
    });
    return { subscribed: Boolean(alert) };
  }

  async subscribe(userId: number, movieCd: number) {
    const movie = await this.prisma.movie.findUnique({
      where: { movieCd },
      select: { movieCd: true },
    });
    if (!movie) throw new NotFoundException('Movie not found');

    await this.prisma.movieMatchAlert.createMany({
      data: [{ userId, movieCd }],
      skipDuplicates: true,
    });
    return { subscribed: true };
  }

  async unsubscribe(userId: number, movieCd: number) {
    await this.prisma.movieMatchAlert.deleteMany({ where: { userId, movieCd } });
    return { subscribed: false };
  }
}
