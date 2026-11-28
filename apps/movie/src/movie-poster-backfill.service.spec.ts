import { Redis } from 'ioredis';
import { MoviePosterBackfillService } from './movie-poster-backfill.service';

jest.mock('ioredis', () => ({ Redis: jest.fn() }));

describe('MoviePosterBackfillService', () => {
  const movies = [
    {
      movieCd: 20266051,
      title: '바다 탐험대 옥토넛',
      openDt: new Date('2026-09-23'),
    },
  ];
  const prisma = {
    movie: {
      findMany: jest.fn().mockResolvedValue(movies),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const resolver = {
    resolve: jest.fn().mockResolvedValue({
      poster: 'https://image.tmdb.org/t/p/w500/poster.jpg',
      plot: '',
      director: '',
      genre: '',
      rating: '',
    }),
  };
  const storage = {
    isReadyPoster: jest.fn().mockReturnValue(true),
    mirrorPoster: jest
      .fn()
      .mockResolvedValue('https://bucket.example/posters/20266051.jpg'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.movie.findMany.mockResolvedValue(movies);
  });

  it('stores a resolved poster for a recent movie with no poster', async () => {
    const service = new MoviePosterBackfillService(
      prisma as never,
      resolver as never,
      storage as never,
    );

    await service.run();

    expect(resolver.resolve).toHaveBeenCalledWith({
      movieCd: '20266051',
      title: '바다 탐험대 옥토넛',
      releaseYear: 2026,
    });
    expect(prisma.movie.updateMany).toHaveBeenCalledWith({
      where: {
        movieCd: 20266051,
        OR: [{ poster: null }, { poster: '' }],
      },
      data: expect.objectContaining({
        poster: 'https://bucket.example/posters/20266051.jpg',
      }),
    });
  });

  it('advances past an unresolved recent movie to an older movie and wraps', async () => {
    const classic = {
      movieCd: 20050082,
      title: '이터널 선샤인',
      openDt: new Date('2005-11-10'),
    };
    prisma.movie.findMany.mockImplementation(async ({ where, take }) =>
      [movies[0], classic]
        .filter((movie) => !where.openDt || movie.openDt >= where.openDt.gte)
        .filter((movie) => !where.movieCd || movie.movieCd < where.movieCd.lt)
        .slice(0, take),
    );
    resolver.resolve.mockResolvedValueOnce({ poster: '' });
    const service = new MoviePosterBackfillService(
      prisma as never,
      resolver as never,
      storage as never,
    );

    await service.run(1);
    await service.run(1);
    expect(resolver.resolve.mock.calls.map(([movie]) => movie.movieCd)).toEqual(
      ['20266051', '20050082'],
    );
    await service.run(1);
    expect(resolver.resolve).toHaveBeenLastCalledWith(
      expect.objectContaining({ movieCd: '20266051' }),
    );
  });

  it('resumes an unfinished sweep after the service restarts', async () => {
    const previousUrl = process.env.MOVIE_POSTER_REDIS_URL;
    process.env.MOVIE_POSTER_REDIS_URL = 'redis://test';
    let cursor: string | null = null;
    const redis = {
      on: jest.fn(),
      get: jest.fn(async () => cursor),
      set: jest.fn(async (_key: string, value: string) => {
        cursor = value;
      }),
      disconnect: jest.fn(),
    };
    jest.mocked(Redis).mockImplementation(() => redis as never);
    const build = () =>
      new MoviePosterBackfillService(
        prisma as never,
        resolver as never,
        storage as never,
      );
    try {
      resolver.resolve.mockResolvedValueOnce({ poster: '' });
      await build().run(1);
      await build().run(1);
      expect(prisma.movie.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ movieCd: { lt: 20266051 } }),
        }),
      );
    } finally {
      if (previousUrl === undefined) delete process.env.MOVIE_POSTER_REDIS_URL;
      else process.env.MOVIE_POSTER_REDIS_URL = previousUrl;
    }
  });

  it('leaves the poster empty when storage mirroring fails', async () => {
    storage.isReadyPoster.mockReturnValueOnce(false);
    await new MoviePosterBackfillService(
      prisma as never,
      resolver as never,
      storage as never,
    ).run();
    expect(prisma.movie.updateMany).not.toHaveBeenCalled();
  });
});
