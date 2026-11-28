import axios from 'axios';
import { MovieMetadataClient } from './movie-metadata.client';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;
process.env.KMDB_API_KEY = 'test-kmdb-key';

describe('MovieMetadataClient identity matching', () => {
  const client = new MovieMetadataClient();

  beforeEach(() => jest.resetAllMocks());

  it('selects the TMDB result whose release year matches the KOFIC movie', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        results: [
          {
            id: 1,
            title: '인턴',
            release_date: '2015-09-24',
            poster_path: '/us.jpg',
          },
          {
            id: 2,
            title: '인턴',
            release_date: '2026-09-16',
            poster_path: '/kr.jpg',
          },
        ],
      },
    });

    await expect(client.fetchTmdbData('인턴', 2026)).resolves.toMatchObject({
      id: 2,
      poster_path: '/kr.jpg',
    });
  });

  it('does not fall back to a different-year TMDB movie', async () => {
    mockedAxios.get.mockResolvedValue({
      data: { results: [{ id: 1, title: '인턴', release_date: '2015-09-24' }] },
    });

    await expect(client.fetchTmdbData('인턴', 2026)).resolves.toBeNull();
  });

  it('skips a different title from the same year in TMDB search', async () => {
    const match = {
      title: '확인 대상',
      release_date: '2026-01-01',
      poster_path: '/right.jpg',
    };
    mockedAxios.get.mockResolvedValue({
      data: {
        results: [
          { ...match, title: '다른 영화', poster_path: '/wrong.jpg' },
          match,
        ],
      },
    });
    await expect(client.fetchTmdbData('확인 대상', 2026)).resolves.toEqual(
      match,
    );
  });

  it('rejects a different title in KMDB even when the production year matches', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        Data: [
          {
            Result: [
              { title: '다른 영화', prodYear: '2026', posters: 'wrong.jpg' },
              {
                title: ' !HS 확인 !HE  대상 ',
                prodYear: '2026',
                posters: 'right.jpg',
              },
            ],
          },
        ],
      },
    });
    await expect(
      client.fetchKmdbData('확인 대상', 2026),
    ).resolves.toMatchObject({ posters: 'right.jpg' });
  });

  it('compares the KMDB production year separately from the local release date', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        Data: [
          {
            Result: [
              {
                title: '이터널 선샤인',
                prodYear: '2005',
                posters: 'wrong.jpg',
              },
              {
                title: '이터널 선샤인',
                prodYear: '2004',
                posters: 'right.jpg',
              },
            ],
          },
        ],
      },
    });
    await expect(
      client.fetchKmdbData('이터널 선샤인', 2005, 2004),
    ).resolves.toMatchObject({ posters: 'right.jpg' });
    expect(
      new URL(mockedAxios.get.mock.calls[0][0]).searchParams.get('releaseDts'),
    ).toBe('20050101');
  });

  it('does not use a different-year movie returned for the English title', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({ data: { results: [] } })
      .mockResolvedValueOnce({
        data: {
          results: [
            { original_title: 'Same Name', release_date: '2012-09-09' },
          ],
        },
      })
      .mockResolvedValueOnce({ data: { results: [] } });
    await expect(
      client.fetchTmdbData('한국어 제목', 2026, 'Same Name'),
    ).resolves.toBeNull();
  });

  it.each([true, false])(
    'checks both movie identity and year after retrying without the title prefix (matching result: %s)',
    async (includeMatch) => {
      const match = {
        id: 3,
        title: '임영웅 | 아임 히어로 더 스타디움 2',
        release_date: '2026-11-18',
        poster_path: '/stadium-2.jpg',
      };
      mockedAxios.get.mockImplementation(async (url) => ({
        data: {
          results:
            new URL(url).searchParams.get('query') ===
            '아임 히어로 더 스타디움 2'
              ? [
                  { ...match, id: 1, title: '아임 히어로 더 스타디움 2' },
                  { ...match, id: 2, release_date: '2024-08-28' },
                  ...(includeMatch ? [match] : []),
                ]
              : [{ ...match, id: 4, title: '다른 영화' }],
        },
      }));

      await expect(
        client.fetchTmdbData('임영웅ㅣ아임 히어로 더 스타디움 2', 2026),
      ).resolves.toEqual(includeMatch ? match : null);
    },
  );

  it('keeps the original-release fallback when the subtitle request fails', async () => {
    const original = {
      title: '가수 | 콘서트 실황',
      release_date: '2024-08-28',
      poster_path: '/original.jpg',
    };
    mockedAxios.get
      .mockResolvedValueOnce({ data: { results: [] } })
      .mockRejectedValueOnce(new Error('subtitle search unavailable'))
      .mockResolvedValueOnce({ data: { results: [original] } });

    await expect(
      client.fetchTmdbData('가수 | 콘서트 실황 앙코르', 2026),
    ).resolves.toEqual(original);
  });

  it('uses the KOFIC English title to find a matching TV poster', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({ data: { results: [] } })
      .mockResolvedValueOnce({ data: { results: [] } })
      .mockResolvedValueOnce({
        data: {
          results: [
            {
              id: 123,
              name: '바다 탐험대 옥토넛 A&B',
              original_name: 'Octonauts: Above & Beyond',
              poster_path: '/octonauts.jpg',
            },
          ],
        },
      });

    await expect(
      client.fetchTmdbData(
        '바다 탐험대 옥토넛 어보브 앤 비욘드',
        2026,
        'Octonauts: Above and Beyond - Season 2',
      ),
    ).resolves.toMatchObject({
      id: 123,
      media_type: 'tv',
      poster_path: '/octonauts.jpg',
    });
  });

  it('returns the English title from KOFIC metadata', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        movieInfoResult: {
          movieInfo: {
            movieNmEn: 'Octonauts: Above and Beyond - Season 2',
            directors: [],
            genres: [],
            audits: [],
          },
        },
      },
    });

    await expect(client.fetchKoficMetadata('20266051')).resolves.toMatchObject({
      englishTitle: 'Octonauts: Above and Beyond - Season 2',
    });
  });

  it('finds the English title in the known production year', async () => {
    const original = {
      original_title: 'International Title',
      release_date: '2004-03-19',
    };
    mockedAxios.get.mockImplementation(async (url) => ({
      data: {
        results:
          new URL(url).searchParams.get('query') === 'International Title'
            ? [original]
            : [],
      },
    }));
    await expect(
      client.fetchTmdbData('한국어 제목', 2005, 'International Title', 2004),
    ).resolves.toEqual(original);
  });

  it('retains the TV fallback for a season title with different production and release years', async () => {
    const show = {
      original_name: 'Octonauts Above and Beyond',
      poster_path: '/tv.jpg',
    };
    mockedAxios.get.mockImplementation(async (url) => ({
      data: { results: new URL(url).pathname === '/3/search/tv' ? [show] : [] },
    }));
    await expect(
      client.fetchTmdbData(
        '바다 탐험대 옥토넛',
        2026,
        'Octonauts Above and Beyond - Season 2',
        2024,
      ),
    ).resolves.toMatchObject({ ...show, media_type: 'tv' });
  });

  it('finds the original release for a marked re-release title', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({ data: { results: [] } })
      .mockResolvedValueOnce({
        data: {
          results: [
            {
              id: 299534,
              title: '어벤져스: 엔드게임',
              release_date: '2019-04-24',
              poster_path: '/endgame.jpg',
            },
          ],
        },
      });

    await expect(
      client.fetchTmdbData('어벤져스: 엔드게임 앙코르', 2026),
    ).resolves.toMatchObject({
      id: 299534,
      poster_path: '/endgame.jpg',
    });
    expect(mockedAxios.get).toHaveBeenCalledTimes(2);
    expect(mockedAxios.get.mock.calls[1][0]).toContain(
      'query=%EC%96%B4%EB%B2%A4%EC%A0%B8%EC%8A%A4%3A%20%EC%97%94%EB%93%9C%EA%B2%8C%EC%9E%84',
    );
  });

  it('selects only the matching-year KMDB movie', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        Data: [
          {
            Result: [
              { title: '인턴', prodYear: '2015', posters: 'us.jpg' },
              { title: '인턴', prodYear: '2026', posters: 'kr.jpg' },
            ],
          },
        ],
      },
    });

    await expect(client.fetchKmdbData('인턴', 2026)).resolves.toMatchObject({
      posters: 'kr.jpg',
    });
  });
});
