import { Logger } from '@nestjs/common';
import axios from 'axios';
import {
  getOriginalReleaseTitle,
  getSeriesBaseTitle,
  isSameMovieTitle,
} from './movie-title-matcher';

const TITLE_SEPARATOR = /[ㅣ|│｜]/u;

export interface TmdbCastMember {
  id: number;
  name?: string;
  character?: string;
  profile_path?: string | null;
}

export class MovieTmdbClient {
  private readonly logger = new Logger(MovieTmdbClient.name);
  private readonly accessToken = process.env.TMDB_API_ACCESS_TOKEN;

  async fetchData(
    title: string,
    releaseYear?: number,
    alternateTitle?: string,
    productionYear?: number,
  ) {
    try {
      if (productionYear && productionYear !== releaseYear) {
        return await this.findByProductionYear(
          title,
          productionYear,
          releaseYear,
          alternateTitle,
        );
      }
      const yearQuery = releaseYear
        ? `&primary_release_year=${releaseYear}`
        : '';
      const results = await this.search(title, yearQuery);
      if (!releaseYear) return results[0] ?? null;
      const parts = title.split(TITLE_SEPARATOR).map((part) => part.trim());
      const subtitle = parts.length === 2 && parts[0] ? parts[1] : '';
      const matchesYear = (movie: { release_date?: string }) =>
        Number(movie.release_date?.slice(0, 4)) === releaseYear;
      const yearMatches = results.filter(matchesYear);
      if (!subtitle && yearMatches.length) return yearMatches[0];
      if (subtitle) {
        const fullTitle = parts.join(' ');
        const directMatch = this.findSeparatedTitle(yearMatches, fullTitle);
        if (directMatch) return directMatch;

        const candidates = await this.search(subtitle, yearQuery).catch(
          (error) => {
            this.logger.warn(`Subtitle search failed for "${title}": ${error}`);
            return [];
          },
        );
        const subtitleMatch = this.findSeparatedTitle(
          candidates.filter(matchesYear),
          fullTitle,
        );
        if (subtitleMatch) return subtitleMatch;
      }

      const originalTitle = getOriginalReleaseTitle(title);
      if (originalTitle) {
        const originals = await this.search(originalTitle);
        const original = originals.find((movie) =>
          isSameMovieTitle(movie.title ?? '', originalTitle),
        );
        if (original) return original;
      }

      return alternateTitle
        ? await this.fetchAlternateTitle(alternateTitle)
        : null;
    } catch (error) {
      this.logger.warn(`fetchData failed for "${title}": ${error}`);
      return null;
    }
  }

  private async findByProductionYear(
    storedTitle: string,
    productionYear: number,
    releaseYear?: number,
    alternateTitle?: string,
  ) {
    const title = getOriginalReleaseTitle(storedTitle) ?? storedTitle;
    const yearQuery = `&primary_release_year=${productionYear}`;
    const inYear = (movies: any[], year: number) =>
      movies.filter(
        (movie) => Number(movie.release_date?.slice(0, 4)) === year,
      );
    const localized = inYear(
      await this.search(title, yearQuery),
      productionYear,
    );
    const match = this.findSeparatedTitle(
      localized,
      title.split(TITLE_SEPARATOR).join(' '),
    );
    if (match || !alternateTitle) return match ?? null;

    const english = inYear(
      await this.search(alternateTitle, yearQuery),
      productionYear,
    );
    const original = this.findTitleMatch(
      english,
      alternateTitle,
      'title',
      'original_title',
    );
    if (original) return original;

    const seriesTitle = getSeriesBaseTitle(alternateTitle);
    if (seriesTitle !== alternateTitle) return this.findTvTitle(seriesTitle);

    if (!releaseYear) return null;
    const localRelease = inYear(
      await this.search(title, `&primary_release_year=${releaseYear}`),
      releaseYear,
    );
    return (
      this.findTitleMatch(
        localRelease,
        alternateTitle,
        'title',
        'original_title',
      ) ?? null
    );
  }

  private findSeparatedTitle(candidates: any[], fullTitle: string) {
    return candidates.find((movie) =>
      [movie.title, movie.original_title].some(
        (candidate) =>
          typeof candidate === 'string' &&
          isSameMovieTitle(
            candidate.split(TITLE_SEPARATOR).join(' '),
            fullTitle,
          ),
      ),
    );
  }

  private async fetchAlternateTitle(alternateTitle: string) {
    const title = getSeriesBaseTitle(alternateTitle);
    const movies = await this.search(title);
    const movie = this.findTitleMatch(movies, title, 'title', 'original_title');
    if (movie) return { ...movie, media_type: 'movie' };

    return this.findTvTitle(title);
  }

  private async findTvTitle(title: string) {
    const shows = await this.search(title, '', 'tv');
    const show = this.findTitleMatch(shows, title, 'name', 'original_name');
    return show ? { ...show, media_type: 'tv' } : null;
  }

  private findTitleMatch(
    items: any[],
    title: string,
    localizedKey: string,
    originalKey: string,
  ) {
    return items.find(
      (item) =>
        isSameMovieTitle(item[localizedKey] ?? '', title) ||
        isSameMovieTitle(item[originalKey] ?? '', title),
    );
  }

  async fetchCast(movieId: number): Promise<TmdbCastMember[]> {
    try {
      const response = await axios.get(this.creditsUrl(movieId), {
        headers: this.headers,
        timeout: 5000,
      });
      return response.data?.cast ?? [];
    } catch (error) {
      this.logger.warn(`fetchCast failed for "${movieId}": ${error}`);
      return [];
    }
  }

  async fetchDirector(movieId: number): Promise<string> {
    try {
      const response = await axios.get(this.creditsUrl(movieId), {
        headers: this.headers,
        timeout: 5000,
      });
      return (
        response.data?.crew
          ?.filter((person) => person.job === 'Director')
          ?.map((person) => person.name?.trim())
          ?.filter(Boolean)
          ?.join(', ') ?? ''
      );
    } catch (error) {
      this.logger.warn(`fetchDirector failed for "${movieId}": ${error}`);
      return '';
    }
  }

  private async search(
    title: string,
    query = '',
    type: 'movie' | 'tv' = 'movie',
  ): Promise<any[]> {
    const url = `https://api.themoviedb.org/3/search/${type}?query=${encodeURIComponent(
      title,
    )}&language=ko-KR${query}`;
    const response = await axios.get(url, {
      headers: this.headers,
      timeout: 5000,
    });
    return response.data?.results ?? [];
  }

  private creditsUrl(movieId: number) {
    return `https://api.themoviedb.org/3/movie/${movieId}/credits?language=ko-KR`;
  }

  private get headers() {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
    };
  }
}
