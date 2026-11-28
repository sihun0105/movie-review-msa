import { MySQLPrismaService } from '@app/prisma';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { MovieMetadataResolverService } from './movie-metadata-resolver.service';
import { MoviePosterStorageService } from './movie-poster-storage.service';

@Injectable()
export class MoviePosterBackfillService implements OnModuleDestroy {
  private readonly logger = new Logger(MoviePosterBackfillService.name);
  private readonly cursorKey = 'movie:poster-backfill:before-movie-cd';
  private readonly redis?: Redis;
  private cursorLoaded = false;
  private beforeMovieCd?: number;
  private activeRun?: Promise<void>;

  constructor(
    private readonly prisma: MySQLPrismaService,
    private readonly resolver: MovieMetadataResolverService,
    private readonly storage: MoviePosterStorageService,
  ) {
    const redisUrl = process.env.MOVIE_POSTER_REDIS_URL;
    if (redisUrl) {
      this.redis = new Redis(redisUrl, {
        lazyConnect: true,
        connectTimeout: 1500,
        commandTimeout: 2000,
        maxRetriesPerRequest: 1,
      });
      this.redis.on('error', () =>
        this.logger.warn('Poster cursor Redis connection error'),
      );
    }
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }

  run(limit = 40): Promise<void> {
    this.activeRun ??= this.processBatch(limit).finally(() => {
      this.activeRun = undefined;
    });
    return this.activeRun;
  }

  private findMissingPosters(limit: number) {
    return this.prisma.movie.findMany({
      where: {
        movieCd:
          this.beforeMovieCd === undefined
            ? undefined
            : { lt: this.beforeMovieCd },
        OR: [{ poster: null }, { poster: '' }],
      },
      orderBy: { movieCd: 'desc' },
      take: limit,
      select: { movieCd: true, title: true, openDt: true },
    });
  }

  private async processBatch(limit: number): Promise<void> {
    if (this.redis && !this.cursorLoaded) {
      this.cursorLoaded = true;
      try {
        const cursor = Number(await this.redis.get(this.cursorKey));
        if (Number.isSafeInteger(cursor) && cursor > 0)
          this.beforeMovieCd = cursor;
      } catch {
        this.logger.warn('Could not read persisted poster cursor');
      }
    }
    let movies = await this.findMissingPosters(limit);
    if (!movies.length && this.beforeMovieCd !== undefined) {
      this.beforeMovieCd = undefined;
      movies = await this.findMissingPosters(limit);
    }
    let updated = 0;

    for (let index = 0; index < movies.length; index += 4) {
      const batch = movies.slice(index, index + 4);
      const results = await Promise.allSettled(
        batch.map(async (movie) => {
          if (!movie.title) return;
          const metadata = await this.resolver.resolve({
            movieCd: String(movie.movieCd),
            title: movie.title,
            releaseYear: movie.openDt?.getFullYear(),
          });
          if (!metadata.poster) return;
          const poster = await this.storage.mirrorPoster(
            metadata.poster,
            movie.movieCd,
          );
          if (!poster || !this.storage.isReadyPoster(poster)) return;
          const result = await this.prisma.movie.updateMany({
            where: {
              movieCd: movie.movieCd,
              OR: [{ poster: null }, { poster: '' }],
            },
            data: {
              poster,
              ...(metadata.plot && { plot: metadata.plot }),
              ...(metadata.director && { director: metadata.director }),
              ...(metadata.genre && { genre: metadata.genre }),
              ...(metadata.rating && { ratting: metadata.rating }),
            },
          });
          updated += result.count;
        }),
      );
      results.forEach((result) => {
        if (result.status === 'rejected') {
          this.logger.warn(`Poster backfill failed: ${result.reason}`);
        }
      });
    }

    this.beforeMovieCd =
      movies.length === limit ? movies[movies.length - 1]?.movieCd : undefined;
    if (this.redis) {
      try {
        await this.redis.set(this.cursorKey, String(this.beforeMovieCd ?? 0));
      } catch {
        this.logger.warn('Could not persist poster cursor');
      }
    }
    this.logger.log(
      `Poster backfill completed: ${updated}/${movies.length} updated`,
    );
  }
}
