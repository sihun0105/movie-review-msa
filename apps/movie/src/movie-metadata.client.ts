import {
  KmdbMovie,
  KmdbResponse,
  KobisMovieListItem,
  KobisMovieListResponse,
  KobisMovie,
  KobisMovieDetailResponse,
  KobisResponse,
} from '@app/common/types/movie-response';
import { Logger } from '@nestjs/common';
import axios from 'axios';
import { MovieTmdbClient, TmdbCastMember } from './movie-tmdb.client';
import { isSameMovieTitle } from './movie-title-matcher';

export { TmdbCastMember } from './movie-tmdb.client';

interface KoficMovieMetadata {
  director: string;
  genre: string;
  rating: string;
  englishTitle: string;
  productionYear?: number;
}
export class MovieMetadataClient {
  private readonly logger = new Logger(MovieMetadataClient.name);
  private readonly tmdbClient = new MovieTmdbClient();
  private readonly koficKey = process.env.KOFIC_API_KEY;
  private readonly kmdbKey = process.env.KMDB_API_KEY;
  private readonly koficBoxOfficeUrl =
    'http://www.kobis.or.kr/kobisopenapi/webservice/rest/boxoffice/searchDailyBoxOfficeList.json';
  private readonly koficMovieDetailUrl =
    'http://www.kobis.or.kr/kobisopenapi/webservice/rest/movie/searchMovieInfo.json';
  private readonly koficMovieListUrl =
    'http://www.kobis.or.kr/kobisopenapi/webservice/rest/movie/searchMovieList.json';
  private readonly kmdbUrl =
    'http://api.koreafilm.or.kr/openapi-data2/wisenut/search_api/search_json2.jsp';

  constructor() {
    if (!this.kmdbKey) {
      this.logger.warn(
        'KMDB_API_KEY is not configured; KMDB lookup is disabled.',
      );
    }
  }

  async fetchKoficBoxOffice(date: string): Promise<KobisMovie[] | null> {
    const url = `${this.koficBoxOfficeUrl}?key=${this.koficKey}&targetDt=${date}`;
    const response = await axios.get<KobisResponse>(url);
    return response.data?.boxOfficeResult?.dailyBoxOfficeList ?? null;
  }
  async fetchKoficMetadata(movieCd: string): Promise<KoficMovieMetadata> {
    try {
      const url = `${this.koficMovieDetailUrl}?key=${this.koficKey}&movieCd=${movieCd}`;
      const response = await axios.get<KobisMovieDetailResponse>(url, {
        timeout: 5000,
      });
      const movieInfo = response.data?.movieInfoResult?.movieInfo;
      const productionYear = movieInfo?.prdtYear?.trim();
      return {
        director: this.joinNames(movieInfo?.directors, 'peopleNm'),
        genre: this.joinNames(movieInfo?.genres, 'genreNm'),
        rating: this.joinNames(movieInfo?.audits, 'watchGradeNm'),
        englishTitle: movieInfo?.movieNmEn?.trim() ?? '',
        productionYear: /^[1-9]\d{3}$/.test(productionYear ?? '')
          ? Number(productionYear)
          : undefined,
      };
    } catch (error) {
      this.logger.warn(`fetchKoficMetadata failed for "${movieCd}": ${error}`);
      return { director: '', genre: '', rating: '', englishTitle: '' };
    }
  }
  async fetchKoficMoviesByDirector(
    directorName: string,
    limit: number,
  ): Promise<KobisMovieListItem[]> {
    if (!this.koficKey || !directorName.trim()) return [];

    try {
      const url = `${this.koficMovieListUrl}?key=${
        this.koficKey
      }&directorNm=${encodeURIComponent(directorName)}&curPage=1&itemPerPage=${
        limit || 12
      }`;
      const response = await axios.get<KobisMovieListResponse>(url);
      const movies = response.data?.movieListResult?.movieList ?? [];
      return movies.filter(
        (movie) =>
          movie.directors?.some(
            (director) => director.peopleNm?.trim() === directorName.trim(),
          ),
      );
    } catch (error) {
      this.logger.warn(
        `fetchKoficMoviesByDirector failed for "${directorName}": ${error}`,
      );
      return [];
    }
  }
  async fetchKmdbData(
    title: string,
    releaseYear?: number,
    productionYear = releaseYear,
  ): Promise<Partial<KmdbMovie>> {
    if (!this.kmdbKey) return null;
    try {
      const year = releaseYear || new Date().getFullYear();
      let url = this.buildKmdbUrl(title, year);
      let response = await axios.get<KmdbResponse>(url, { timeout: 5000 });

      if (!response.data?.Data?.[0]?.Result?.length && !releaseYear) {
        url = this.buildKmdbUrl(title);
        response = await axios.get<KmdbResponse>(url, { timeout: 5000 });
      }

      const results = response.data?.Data?.[0]?.Result ?? [];
      const result = results.find(
        (movie) =>
          (!productionYear || Number(movie.prodYear) === productionYear) &&
          isSameMovieTitle(
            movie.title?.replace(/!H[SE]/gi, '').replace(/ㅣ/g, '|') ?? '',
            title.replace(/ㅣ/g, '|'),
          ),
      );
      if (!result) return null;
      return {
        title: result.title,
        plots: result.plots,
        posters: this.getHighResKmdbPoster(result.posters),
        vods: result.vods,
        directors: result.directors,
        genre: result.genre,
        rating: result.rating,
      };
    } catch (error) {
      this.logger.warn(`fetchKmdbData failed for "${title}": ${error}`);
      return null;
    }
  }
  async fetchTmdbData(
    title: string,
    releaseYear?: number,
    alternateTitle?: string,
    productionYear?: number,
  ) {
    return this.tmdbClient.fetchData(
      title,
      releaseYear,
      alternateTitle,
      productionYear,
    );
  }
  async fetchTmdbCast(movieId: number): Promise<TmdbCastMember[]> {
    return this.tmdbClient.fetchCast(movieId);
  }
  async fetchTmdbDirector(movieId: number): Promise<string> {
    return this.tmdbClient.fetchDirector(movieId);
  }

  private buildKmdbUrl(title: string, releaseYear?: number) {
    const yearQuery = releaseYear
      ? `&releaseDts=${releaseYear}0101&releaseDte=${releaseYear}1231`
      : '';
    return `${this.kmdbUrl}?collection=kmdb_new2&ServiceKey=${
      this.kmdbKey
    }&detail=Y&title=${encodeURIComponent(title)}&sort=prodYear,0${yearQuery}`;
  }

  private getHighResKmdbPoster(posters: string): string {
    const urls = posters?.split('|') ?? [];
    return urls.find((url) => url.includes('/MD/')) || urls[0] || '';
  }

  private joinNames<T extends Record<string, string>>(
    items: T[] | undefined,
    key: keyof T,
  ): string {
    return (
      items
        ?.map((item) => item[key]?.trim())
        ?.filter(Boolean)
        ?.join(', ') ?? ''
    );
  }
}
