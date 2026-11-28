import { MovieSyncService } from './movie-sync.service';

jest.mock('moment', () => ({
  __esModule: true,
  default: jest.requireActual('moment'),
}));

describe('MovieSyncService poster updates', () => {
  it('preserves the previous poster when mirroring has no ready replacement', async () => {
    const previous = 'https://cdn.bollae.kr/posters/20050082-good.jpg';
    const external = 'https://image.tmdb.org/t/p/w500/temporary.jpg';
    let poster = previous;
    const upsert = jest.fn(async ({ update }) => {
      poster = update.poster ?? poster;
    });
    const service = new MovieSyncService(
      { movie: { findMany: jest.fn().mockResolvedValue([]), upsert } } as never,
      {
        mirrorPoster: jest.fn().mockResolvedValue(external),
        isReadyPoster: jest.fn().mockReturnValue(false),
      } as never,
      { resolve: jest.fn().mockResolvedValue({ poster: external }) } as never,
      { run: jest.fn().mockResolvedValue(undefined) } as never,
    );
    jest
      .spyOn((service as any).metadataClient, 'fetchKoficBoxOffice')
      .mockResolvedValue([
        {
          movieCd: '20050082',
          movieNm: '이터널 선샤인',
          openDt: '2005-11-10',
          audiAcc: '100',
          rank: '1',
          rankInten: '0',
          rankOldAndNew: 'OLD',
          rnum: '1',
          audiChange: '0',
          audiCnt: '10',
          audiInten: '0',
          salesAcc: '100',
          salesAmt: '10',
          salesChange: '0',
          salesInten: '0',
          salesShare: '10',
          scrnCnt: '1',
          showCnt: '1',
        },
      ]);

    await service.fetchMovies();
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(poster).toBe(previous);
    expect(upsert.mock.calls[0][0].create.poster).toBe('');
  });
});
