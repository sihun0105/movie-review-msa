import axios from 'axios';
import { PNG } from 'pngjs';
import { MoviePosterStorageService } from './movie-poster-storage.service';

jest.mock('axios');

function pngPixel(color: number) {
  const image = new PNG({ width: 1, height: 1 });
  image.data.set([color, 0, 0, 255]);
  return PNG.sync.write(image);
}
const png = pngPixel(100);

describe('MoviePosterStorageService', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      FILE_STORAGE_DRIVER: 's3',
      AWS_S3_BUCKET: 'bollae-uploads',
      AWS_REGION: 'ap-northeast-2',
      AWS_S3_PUBLIC_URL: 'https://cdn.bollae.kr/',
    };
    (axios.get as jest.Mock).mockResolvedValue({
      data: png,
      headers: { 'content-type': 'image/png' },
    });
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('changes the S3 key when bytes at the same origin URL change', async () => {
    const service = new MoviePosterStorageService();
    const send = jest
      .spyOn((service as any).s3Client, 'send')
      .mockResolvedValue({});

    const source = 'https://image.tmdb.org/t/p/w500/poster.jpg';
    const oldUrl = await service.mirrorPoster(source, 20256308);
    jest.mocked(axios.get).mockResolvedValue({
      data: pngPixel(200),
      headers: { 'content-type': 'image/png' },
    });
    const correctedUrl = await service.mirrorPoster(source, 20256308);

    expect(oldUrl).not.toBe(correctedUrl);
    expect(oldUrl).toMatch(/posters\/20256308-[a-f0-9]{16}\.png$/);
    expect(correctedUrl).toMatch(/posters\/20256308-[a-f0-9]{16}\.png$/);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('rejects JPEG markers around invalid image data', async () => {
    const service = new MoviePosterStorageService();
    const send = jest
      .spyOn((service as any).s3Client, 'send')
      .mockResolvedValue({});
    jest.mocked(axios.get).mockResolvedValue({
      data: Buffer.concat([
        Buffer.from([255, 216, 255]),
        Buffer.alloc(16),
        Buffer.from([255, 217]),
      ]),
      headers: { 'content-type': 'image/jpeg' },
    });
    await expect(
      service.mirrorPoster('https://image.tmdb.org/t/p/w500/corrupt.jpg', 1),
    ).resolves.toBe('');
    expect(send).not.toHaveBeenCalled();
  });

  it('does not return a URL when the uploaded bytes cannot be read publicly', async () => {
    const service = new MoviePosterStorageService();
    const send = jest
      .spyOn((service as any).s3Client, 'send')
      .mockResolvedValue({});
    jest
      .mocked(axios.get)
      .mockResolvedValueOnce({
        data: png,
        headers: { 'content-type': 'image/png' },
      })
      .mockRejectedValueOnce(new Error('forbidden'));
    await expect(
      service.mirrorPoster('https://image.tmdb.org/t/p/w500/image.png', 1),
    ).resolves.toBe('');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not treat a missing S3 bucket as local storage', async () => {
    delete process.env.AWS_S3_BUCKET;
    const service = new MoviePosterStorageService();
    expect(
      service.isReadyPoster('https://image.tmdb.org/t/p/w500/external.png'),
    ).toBe(false);
    await expect(
      service.mirrorPoster('https://image.tmdb.org/t/p/w500/external.png', 1),
    ).resolves.toBe('');
  });

  it('does not declare an unsupported image format broken', async () => {
    const service = new MoviePosterStorageService();
    jest.mocked(axios.get).mockResolvedValue({
      data: Buffer.from('opaque avif data'),
      headers: { 'content-type': 'image/avif' },
    });
    await expect(
      service.inspectPoster('https://image.tmdb.org/t/p/w500/old.avif'),
    ).resolves.toBe('unverified');
  });

  it('never uploads HTML even when the provider declares image/jpeg', async () => {
    const service = new MoviePosterStorageService();
    const send = jest
      .spyOn((service as any).s3Client, 'send')
      .mockResolvedValue({});
    (axios.get as jest.Mock).mockResolvedValue({
      data: Buffer.from('<html>upstream error</html>'),
      headers: { 'content-type': 'image/jpeg' },
    });
    await expect(
      service.mirrorPoster('https://image.tmdb.org/t/p/w500/broken.jpg', 1),
    ).resolves.toBe('');
    expect(send).not.toHaveBeenCalled();
  });

  it('does not return an external URL when the S3 upload fails', async () => {
    const service = new MoviePosterStorageService();
    jest
      .spyOn((service as any).s3Client, 'send')
      .mockRejectedValue(new Error('upload failed'));
    await expect(
      service.mirrorPoster('https://image.tmdb.org/t/p/w500/valid.png', 1),
    ).resolves.toBe('');
  });
});
