import axios from 'axios';
import { MovieMetadataResolverService } from './movie-metadata-resolver.service';

jest.mock('axios');
const get = axios.get as jest.MockedFunction<typeof axios.get>;

describe('MovieMetadataResolverService', () => {
  beforeEach(() => jest.resetAllMocks());

  it.each([true, false])(
    'uses the production year without accepting another film (matching result: %s)',
    async (includeMatch) => {
      get.mockImplementation(async (url: string) => {
        const request = new URL(url);
        if (request.hostname === 'www.kobis.or.kr') {
          return {
            data: {
              movieInfoResult: {
                movieInfo: {
                  prdtYear: '2004',
                  movieNmEn: 'Eternal Sunshine',
                  directors: [{ peopleNm: '미셸 공드리' }],
                },
              },
            },
          };
        }
        const impostor = {
          title: '다른 작품',
          original_title: 'Eternal Sunshine',
          release_date: '2018-02-01',
          poster_path: '/wrong.jpg',
        };
        const year = request.searchParams.get('primary_release_year');
        const results =
          year === '2004'
            ? [
                {
                  ...impostor,
                  original_title: 'Other film',
                  release_date: '2004-01-01',
                },
                ...(includeMatch
                  ? [
                      {
                        title: '이터널 선샤인',
                        original_title: 'Eternal Sunshine of the Spotless Mind',
                        release_date: '2004-03-19',
                        poster_path: '/eternal.jpg',
                      },
                    ]
                  : []),
              ]
            : year
            ? [
                {
                  ...impostor,
                  title: '이터널 선샤인',
                  original_title: 'Other film',
                  release_date: '2005-01-01',
                },
              ]
            : [impostor];
        return { data: { results } };
      });

      const result = await new MovieMetadataResolverService().resolve({
        movieCd: '20050082',
        title: '이터널 선샤인',
        releaseYear: 2005,
      });
      expect(result.poster).toBe(
        includeMatch ? 'https://image.tmdb.org/t/p/w500/eternal.jpg' : '',
      );
    },
  );
});
