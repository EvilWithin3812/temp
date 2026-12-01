import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { ObjectStore } from './objectStore';

/**
 * The media bucket on AWS (private; CloudFront serves `media/*` through OAC). Uploads go
 * straight from the phone to S3 with a presigned PUT whose signature covers the content type and
 * the exact length, so the link can't be used for anything else. The Lambda's role may get, put
 * and delete in this bucket only (infra/lib/appStack.ts); a copy needs only get and put.
 */
export function createS3ObjectStore(bucket: string, client?: S3Client): ObjectStore {
  // No automatic checksums: a browser PUT to a presigned URL can't send them.
  const s3 = client ?? new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' });

  return {
    async presignUpload(key, { contentType, bytes, expiresInSec }) {
      const url = await getSignedUrl(
        s3,
        new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: bytes }),
        { expiresIn: expiresInSec, signableHeaders: new Set(['content-type', 'content-length']) },
      );
      return { url, headers: { 'Content-Type': contentType } };
    },

    async get(key) {
      try {
        const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!out.Body) return null;
        // A view, not a copy: a video can be 40 MB.
        const bytes = await out.Body.transformToByteArray();
        return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      } catch (err) {
        if (err instanceof NoSuchKey) return null;
        throw err;
      }
    },

    async put(key, body, { contentType, cacheControl }) {
      await s3.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType, CacheControl: cacheControl }),
      );
    },

    async copy(from, to, { contentType, cacheControl }) {
      await s3.send(
        new CopyObjectCommand({
          Bucket: bucket,
          CopySource: `${bucket}/${from}`,
          Key: to,
          MetadataDirective: 'REPLACE',
          ContentType: contentType,
          CacheControl: cacheControl,
        }),
      );
    },

    async delete(key) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}
