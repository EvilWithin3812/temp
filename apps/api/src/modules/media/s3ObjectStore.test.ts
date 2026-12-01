import {
  NoSuchKey,
  S3Client,
  type CopyObjectCommand,
  type GetObjectCommand,
  type PutObjectCommand,
} from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import { createS3ObjectStore } from './s3ObjectStore';

const ID = '3f1c2a4e-8b7d-4c6e-9a1b-2d3e4f5a6b7c';
const client = () =>
  new S3Client({
    region: 'ap-south-1',
    credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'not-a-secret' },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });

describe('S3 object store', () => {
  it('presigns a PUT that only accepts that exact type and length, for 10 minutes', async () => {
    const store = createS3ObjectStore('circle-media', client());
    const { url, headers } = await store.presignUpload(`uploads/${ID}.jpg`, {
      contentType: 'image/jpeg',
      bytes: 1234,
      expiresInSec: 600,
    });
    const u = new URL(url);
    expect(u.hostname).toBe('circle-media.s3.ap-south-1.amazonaws.com');
    expect(u.pathname).toBe(`/uploads/${ID}.jpg`);
    expect(u.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(u.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
    expect(url).not.toMatch(/checksum/i);
    expect(headers).toEqual({ 'Content-Type': 'image/jpeg' });
  });

  it('gets (null when missing), puts with cache headers, deletes', async () => {
    const s3 = client();
    const send = vi.spyOn(s3, 'send');
    const store = createS3ObjectStore('circle-media', s3);

    send.mockRejectedValueOnce(new NoSuchKey({ message: 'missing', $metadata: {} }));
    expect(await store.get(`uploads/${ID}.jpg`)).toBeNull();
    send.mockResolvedValueOnce({ Body: { transformToByteArray: async () => new Uint8Array([1, 2]) } } as never);
    expect(await store.get(`media/${ID}.jpg`)).toEqual(Buffer.from([1, 2]));
    expect((send.mock.calls[1]![0] as GetObjectCommand).input).toEqual({ Bucket: 'circle-media', Key: `media/${ID}.jpg` });

    send.mockResolvedValueOnce({} as never);
    await store.put(`media/${ID}.jpg`, Buffer.from([1]), { contentType: 'image/jpeg', cacheControl: 'public, max-age=1' });
    expect((send.mock.calls[2]![0] as PutObjectCommand).input).toMatchObject({
      Bucket: 'circle-media',
      Key: `media/${ID}.jpg`,
      ContentType: 'image/jpeg',
      CacheControl: 'public, max-age=1',
    });

    send.mockResolvedValueOnce({} as never);
    await store.delete(`media/${ID}.jpg`);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('presigns video uploads for video/mp4 at uploads/<id>.mp4', async () => {
    const store = createS3ObjectStore('circle-media', client());
    const { url, headers } = await store.presignUpload(`uploads/${ID}.mp4`, {
      contentType: 'video/mp4',
      bytes: 25_000_000,
      expiresInSec: 600,
    });
    expect(new URL(url).pathname).toBe(`/uploads/${ID}.mp4`);
    expect(headers).toEqual({ 'Content-Type': 'video/mp4' });
  });

  it('copies inside the bucket (no re-upload), replacing type and cache headers', async () => {
    const s3 = client();
    const send = vi.spyOn(s3, 'send').mockResolvedValue({} as never);
    const store = createS3ObjectStore('circle-media', s3);
    await store.copy(`uploads/${ID}.mp4`, `media/${ID}.mp4`, { contentType: 'video/mp4', cacheControl: 'public, max-age=3600' });
    expect((send.mock.calls[0]![0] as CopyObjectCommand).input).toEqual({
      Bucket: 'circle-media',
      CopySource: `circle-media/uploads/${ID}.mp4`,
      Key: `media/${ID}.mp4`,
      MetadataDirective: 'REPLACE',
      ContentType: 'video/mp4',
      CacheControl: 'public, max-age=3600',
    });
  });
});
