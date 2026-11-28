import type { MySQLPrismaService } from '@app/prisma';
import type { MovieMetadataResolverService } from './movie-metadata-resolver.service';
import type {
  MoviePosterStorageService,
  PosterHealth,
} from './movie-poster-storage.service';

const PAGE_SIZE = 40;
const PROBE_CONCURRENCY = 4;
const posterFields = {
  movieCd: true,
  title: true,
  openDt: true,
  poster: true,
} as const;

type PosterRow = {
  movieCd: number;
  title: string | null;
  openDt: Date | null;
  poster: string | null;
};

type RepairStatus =
  | PosterHealth
  | 'not-found'
  | 'no-candidate'
  | 'storage-failed'
  | 'repaired'
  | 'concurrent-change';

export class MoviePosterMaintenanceService {
  constructor(
    private readonly prisma: MySQLPrismaService,
    private readonly resolver: MovieMetadataResolverService,
    private readonly storage: MoviePosterStorageService,
  ) {}

  async audit(beforeMovieCd?: number, repair = false) {
    const rows = await this.prisma.movie.findMany({
      where:
        beforeMovieCd === undefined ? {} : { movieCd: { lt: beforeMovieCd } },
      orderBy: { movieCd: 'desc' },
      take: PAGE_SIZE + 1,
      select: posterFields,
    });
    const page = rows.slice(0, PAGE_SIZE);
    const entries = [];
    for (let offset = 0; offset < page.length; offset += PROBE_CONCURRENCY) {
      entries.push(
        ...(await Promise.all(
          page.slice(offset, offset + PROBE_CONCURRENCY).map(async (movie) => ({
            movieCd: movie.movieCd,
            title: movie.title,
            status: repair
              ? await this.repair(movie)
              : await this.storage.inspectPoster(movie.poster),
          })),
        )),
      );
    }
    return {
      entries,
      nextBeforeMovieCd:
        rows.length > PAGE_SIZE ? page[page.length - 1].movieCd : null,
    };
  }

  async retry(
    movieCd: number,
  ): Promise<{ movieCd: number; status: RepairStatus }> {
    const movie = await this.prisma.movie.findUnique({
      where: { movieCd },
      select: posterFields,
    });
    return { movieCd, status: movie ? await this.repair(movie) : 'not-found' };
  }

  private async repair(movie: PosterRow): Promise<RepairStatus> {
    const status = await this.storage.inspectPoster(movie.poster);
    if (status !== 'missing' && status !== 'broken') return status;
    if (!movie.title?.trim()) return 'no-candidate';

    const metadata = await this.resolver.resolve({
      movieCd: String(movie.movieCd),
      title: movie.title,
      releaseYear: movie.openDt?.getUTCFullYear(),
    });
    if (!metadata.poster) return 'no-candidate';

    const poster = await this.storage.mirrorPoster(
      metadata.poster,
      movie.movieCd,
    );
    if (
      !poster ||
      !this.storage.isReadyPoster(poster) ||
      (await this.storage.inspectPoster(poster)) !== 'healthy'
    )
      return 'storage-failed';

    const updated = await this.prisma.$executeRaw`
      UPDATE Movie
      SET poster = ${poster}
      WHERE movieCd = ${movie.movieCd}
        AND CAST(poster AS BINARY) <=> CAST(${movie.poster} AS BINARY)
    `;
    return updated ? 'repaired' : 'concurrent-change';
  }
}
