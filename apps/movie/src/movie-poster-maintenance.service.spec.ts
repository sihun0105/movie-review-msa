import { MoviePosterMaintenanceService } from './movie-poster-maintenance.service';

const movie = {
  movieCd: 20050082,
  title: '이터널 선샤인',
  openDt: new Date('2005-11-10'),
  poster: 'https://image.tmdb.org/t/p/w500/old.jpg',
};
const replacement = 'https://cdn.bollae.kr/posters/20050082-new.jpg';

function setup() {
  const database = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    movie: {
      findUnique: jest.fn().mockResolvedValue(movie),
      findMany: jest.fn().mockResolvedValue([movie]),
    },
  };
  const resolver = {
    resolve: jest.fn().mockResolvedValue({ poster: replacement }),
  };
  const storage = {
    inspectPoster: jest.fn().mockResolvedValue('healthy'),
    mirrorPoster: jest.fn().mockResolvedValue(replacement),
    isReadyPoster: jest.fn().mockReturnValue(true),
  };
  return {
    database,
    resolver,
    storage,
    service: new MoviePosterMaintenanceService(
      database as never,
      resolver as never,
      storage as never,
    ),
  };
}

describe('MoviePosterMaintenanceService', () => {
  it('reports broken entries without changing them during an audit', async () => {
    const { service, storage, resolver, database } = setup();
    storage.inspectPoster.mockResolvedValue('broken');
    await expect(service.audit()).resolves.toMatchObject({
      entries: [{ movieCd: 20050082, status: 'broken' }],
    });
    expect(resolver.resolve).not.toHaveBeenCalled();
    expect(database.$executeRaw).not.toHaveBeenCalled();
  });

  it('repairs one confirmed broken poster with a guarded update', async () => {
    const { service, storage, database } = setup();
    storage.inspectPoster.mockResolvedValueOnce('broken');
    await expect(service.retry(movie.movieCd)).resolves.toMatchObject({
      status: 'repaired',
    });
    const [sql, ...params] = database.$executeRaw.mock.calls[0];
    expect(sql.join('?')).toContain(
      'CAST(poster AS BINARY) <=> CAST(? AS BINARY)',
    );
    expect(params).toEqual([replacement, movie.movieCd, movie.poster]);
  });

  it.each(['unverified', 'healthy'])(
    'leaves a %s poster alone',
    async (status) => {
      const { service, storage, resolver, database } = setup();
      storage.inspectPoster.mockResolvedValue(status);
      await expect(service.retry(movie.movieCd)).resolves.toMatchObject({
        status,
      });
      expect(resolver.resolve).not.toHaveBeenCalled();
      expect(database.$executeRaw).not.toHaveBeenCalled();
    },
  );

  it('reports a concurrent replacement instead of overwriting it', async () => {
    const { service, storage, database } = setup();
    storage.inspectPoster.mockResolvedValueOnce('broken');
    database.$executeRaw.mockResolvedValue(0);
    await expect(service.retry(movie.movieCd)).resolves.toMatchObject({
      status: 'concurrent-change',
    });
  });

  it('can repair broken entries in an explicitly opted-in audit', async () => {
    const { service, storage } = setup();
    storage.inspectPoster.mockResolvedValueOnce('broken');
    await expect(service.audit(undefined, true)).resolves.toMatchObject({
      entries: [{ movieCd: 20050082, status: 'repaired' }],
    });
  });
});
