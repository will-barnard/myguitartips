// Cloudflare R2 over its S3 API. Two buckets:
//   private  course videos, PDFs, lesson images — only ever reached through
//            presigned URLs issued after an access check
//   public   marketing images and promo videos, served from a custom domain
//
// Presigned URLs only work on R2's S3 endpoint, not on custom domains —
// that's why the private bucket has no domain and the public one does.
//
// Buckets need a CORS rule allowing PUT from the site origin and exposing
// ETag (multipart completion needs each part's ETag). See README.
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import {
  S3Client, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand, HeadObjectCommand, GetObjectCommand, PutObjectCommand, DeleteObjectsCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';
import { misconfigured } from '../lib/errors.js';

let client = null;

export const r2Configured = () => Boolean(config.r2.accountId || config.r2.endpoint) && Boolean(config.r2.accessKeyId && config.r2.secretAccessKey);

export function r2() {
  if (!r2Configured()) {
    throw misconfigured('Cloudflare R2 is not configured (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY) — uploads and lesson media are off');
  }
  if (!client) {
    client = new S3Client({
      region: 'auto',
      endpoint: config.r2.endpoint || `https://${config.r2.accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: Boolean(config.r2.endpoint),
      credentials: { accessKeyId: config.r2.accessKeyId, secretAccessKey: config.r2.secretAccessKey },
    });
  }
  return client;
}

export const bucketFor = (visibility) => (visibility === 'public' ? config.r2.publicBucket : config.r2.privateBucket);

export async function createMultipart(bucket, key, contentType) {
  const out = await r2().send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }));
  return out.UploadId;
}

export function presignPart(bucket, key, uploadId, partNumber, expiresIn = 6 * 3600) {
  return getSignedUrl(r2(), new UploadPartCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }), { expiresIn });
}

export async function completeMultipart(bucket, key, uploadId, parts) {
  await r2().send(new CompleteMultipartUploadCommand({
    Bucket: bucket, Key: key, UploadId: uploadId,
    MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
  }));
}

export async function abortMultipart(bucket, key, uploadId) {
  await r2().send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId })).catch(() => {});
}

export async function head(bucket, key) {
  try {
    const h = await r2().send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { bytes: h.ContentLength, contentType: h.ContentType };
  } catch (err) {
    if (err.$metadata?.httpStatusCode === 404 || err.name === 'NotFound') return null;
    throw err;
  }
}

export function presignGet(bucket, key, { expiresIn = config.playbackTtlSeconds, downloadName } = {}) {
  return getSignedUrl(r2(), new GetObjectCommand({
    Bucket: bucket, Key: key,
    ...(downloadName ? { ResponseContentDisposition: `attachment; filename="${downloadName.replace(/["\\\r\n]/g, '')}"` } : {}),
  }), { expiresIn });
}

export const publicUrl = (key) => `${config.r2.publicBaseUrl}/${key.split('/').map(encodeURIComponent).join('/')}`;

export async function downloadTo(bucket, key, filePath) {
  const out = await r2().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  await pipeline(out.Body, fs.createWriteStream(filePath));
}

export async function uploadFile(bucket, key, filePath, contentType) {
  const { size } = await fs.promises.stat(filePath);
  await r2().send(new PutObjectCommand({
    Bucket: bucket, Key: key, Body: fs.createReadStream(filePath), ContentLength: size, ContentType: contentType,
    // Renditions never change in place (new upload → new key), so cache hard.
    CacheControl: 'public, max-age=31536000, immutable',
  }));
  return size;
}

export async function deleteKeys(bucket, keys) {
  for (let i = 0; i < keys.length; i += 1000) {
    const chunk = keys.slice(i, i + 1000);
    if (chunk.length) await r2().send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true } }));
  }
}
