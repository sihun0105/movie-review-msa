import { notifyMovieMatchSubscribers } from './movie-match-notifications';

describe('notifyMovieMatchSubscribers', () => {
  const database = { movie: { findMany: jest.fn() }, $executeRaw: jest.fn() };
  const post = { id: 'match-1', userno: 5, movieTitle: '이터널 선샤인' };
  const movie = { movieCd: 20050082, title: post.movieTitle };

  beforeEach(() => jest.resetAllMocks());

  it('inserts notifications for matching subscribers except the author and deleted users', async () => {
    database.movie.findMany.mockResolvedValue([movie]);

    await notifyMovieMatchSubscribers(database as never, post, movie.movieCd);

    expect(database.movie.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { movieCd: movie.movieCd } }),
    );
    const [query, ...params] = database.$executeRaw.mock.calls[0];
    expect(query.join('?')).toContain('alert.userId <> ?');
    expect(query.join('?')).toContain('subscriber.deletedAt IS NULL');
    expect(params).toEqual([
      post.id,
      '‘이터널 선샤인’에 새 매칭이 등록됐어요.',
      post.id,
      movie.movieCd,
      post.userno,
    ]);
  });

  it('skips a selected code when its title differs from the posted one', async () => {
    database.movie.findMany.mockResolvedValue([{ ...movie, title: '다른 영화' }]);
    await notifyMovieMatchSubscribers(database as never, post, movie.movieCd);
    expect(database.$executeRaw).not.toHaveBeenCalled();
  });

  it('resolves legacy title-only posts when the title is unique', async () => {
    database.movie.findMany.mockResolvedValue([movie]);
    await notifyMovieMatchSubscribers(database as never, post);
    expect(database.movie.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { title: post.movieTitle }, take: 2 }),
    );
    expect(database.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('skips title-only posts when several films share the title', async () => {
    database.movie.findMany.mockResolvedValue([movie, { ...movie, movieCd: 2 }]);
    await notifyMovieMatchSubscribers(database as never, post);
    expect(database.$executeRaw).not.toHaveBeenCalled();
  });
});
