import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import axios from 'axios';
import { createHash } from 'crypto';
import { detectPosterFormat } from './movie-poster-format';

const PROVIDER_HOSTS = new Set([
  'image.tmdb.org',
  'file.koreafilm.or.kr',
  'www.kmdb.or.kr',
]);

export type PosterHealth = 'missing' | 'healthy' | 'broken' | 'unverified';

@Injectable()
export class MoviePosterStorageService implements OnModuleDestroy {
  private readonly logger = new Logger(MoviePosterStorageService.name);
  private readonly storageDriver = process.env.FILE_STORAGE_DRIVER ?? 'local';
  private readonly s3Bucket = process.env.AWS_S3_BUCKET;
  private readonly s3Region = process.env.AWS_REGION ?? 'ap-northeast-2';
  private readonly s3PublicUrl = process.env.AWS_S3_PUBLIC_URL;
  private readonly s3Client = new S3Client({ region: this.s3Region });

  onModuleDestroy() {
    this.s3Client.destroy();
  }

  async mirrorPoster(posterUrl: string, movieCd: number): Promise<string> {
    if (!posterUrl) return '';

    try {
      if (!this.canFetch(posterUrl)) return '';
      if (this.storageDriver === 's3' && !this.s3Bucket) {
        throw new Error('S3 bucket is not configured');
      }
      const { body } = await this.download(posterUrl);
      const format = detectPosterFormat(body);
      if (!format || format === 'unverified') {
        throw new Error('Unsupported or invalid poster data');
      }
      if (!this.isS3Enabled() || this.isStoredPoster(posterUrl))
        return posterUrl;
      const fingerprint = createHash('sha256')
        .update(body)
        .digest('hex')
        .slice(0, 16);
      const key = `posters/${movieCd}-${fingerprint}.${format.extension}`;

      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.s3Bucket,
          Key: key,
          Body: body,
          ContentType: format.contentType,
        }),
        { abortSignal: AbortSignal.timeout(10000) },
      );

      const publicUrl = `${this.getPublicBaseUrl()}/${key}`;
      if (!this.canFetch(publicUrl))
        throw new Error('Invalid public poster URL');
      const published = await this.download(publicUrl);
      if (!published.body.equals(body))
        throw new Error('Public poster bytes differ');
      return publicUrl;
    } catch (error) {
      this.logger.warn(
        `Failed to mirror poster for movieCd=${movieCd}: ${
          axios.isAxiosError(error)
            ? error.code ?? error.response?.status
            : error instanceof Error
            ? error.message
            : 'unknown error'
        }`,
      );
      return '';
    }
  }

  async inspectPoster(posterUrl: string | null): Promise<PosterHealth> {
    if (!posterUrl?.trim()) return 'missing';
    if (!this.canFetch(posterUrl)) return 'unverified';
    try {
      const { body, contentType } = await this.download(posterUrl);
      const format = detectPosterFormat(body, contentType);
      if (!format) return 'broken';
      return format === 'unverified' ? 'unverified' : 'healthy';
    } catch (error) {
      const status = axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
      return status === 404 || status === 410 ? 'broken' : 'unverified';
    }
  }

  isReadyPoster(posterUrl?: string | null): boolean {
    if (this.storageDriver !== 's3') return Boolean(posterUrl);
    return Boolean(
      this.s3Bucket && posterUrl && this.isStoredPoster(posterUrl),
    );
  }

  private isS3Enabled(): boolean {
    return this.storageDriver === 's3' && Boolean(this.s3Bucket);
  }

  private isStoredPoster(posterUrl: string): boolean {
    const publicBaseUrl = this.getPublicBaseUrl();
    const bucketBaseUrl = `https://${this.s3Bucket}.s3.${this.s3Region}.amazonaws.com`;
    return (
      posterUrl.startsWith(`${publicBaseUrl}/posters/`) ||
      posterUrl.startsWith(`${bucketBaseUrl}/posters/`)
    );
  }

  private getPublicBaseUrl(): string {
    return (
      this.s3PublicUrl?.replace(/\/$/, '') ??
      `https://${this.s3Bucket}.s3.${this.s3Region}.amazonaws.com`
    );
  }

  private canFetch(value: string): boolean {
    try {
      const url = new URL(value);
      return (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.port &&
        (PROVIDER_HOSTS.has(url.hostname) || this.isStoredPoster(url.href))
      );
    } catch {
      return false;
    }
  }

  private async download(posterUrl: string) {
    const response = await axios.get<ArrayBuffer>(posterUrl, {
      responseType: 'arraybuffer',
      timeout: 10000,
      signal: AbortSignal.timeout(10000),
      maxContentLength: 6 * 1024 * 1024,
      maxRedirects: 0,
    });
    const contentType = response.headers['content-type'];
    return {
      body: Buffer.from(response.data),
      contentType: typeof contentType === 'string' ? contentType : undefined,
    };
  }
}
