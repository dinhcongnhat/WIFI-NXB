// One-off copy of every object from the old MinIO bucket into the new S3 gateway (versitygw),
// verifying each object by sha256 read-back. Source is only read.
// Usage (from the app image, host network):
//   SRC_ENDPOINT=http://127.0.0.1:9000 SRC_ACCESS_KEY=.. SRC_SECRET_KEY=.. \
//   DST_ENDPOINT=http://127.0.0.1:9100 DST_ACCESS_KEY=.. DST_SECRET_KEY=.. BUCKET=wifimarketing \
//   node scripts/migrate-minio-to-s3gw.mjs
import { S3Client, CreateBucketCommand, HeadBucketCommand, ListObjectsV2Command, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';

const env = (k) => { const v = process.env[k]; if (!v) throw new Error(`${k} is required`); return v; };
const client = (p) => new S3Client({ endpoint: env(`${p}_ENDPOINT`), region: 'us-east-1', forcePathStyle: true,
  credentials: { accessKeyId: env(`${p}_ACCESS_KEY`), secretAccessKey: env(`${p}_SECRET_KEY`) } });
const src = client('SRC'); const dst = client('DST'); const bucket = env('BUCKET');
const bytesOf = async (r) => Buffer.from(await r.Body.transformToByteArray());
const sha = (b) => createHash('sha256').update(b).digest('hex');

try { await dst.send(new HeadBucketCommand({ Bucket: bucket })); } catch { await dst.send(new CreateBucketCommand({ Bucket: bucket })); }
let token; let count = 0; let size = 0; const failed = [];
do {
  const page = await src.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
  for (const o of page.Contents ?? []) {
    const r = await src.send(new GetObjectCommand({ Bucket: bucket, Key: o.Key }));
    const body = await bytesOf(r);
    await dst.send(new PutObjectCommand({ Bucket: bucket, Key: o.Key, Body: body, ContentType: r.ContentType, CacheControl: r.CacheControl }));
    const back = await bytesOf(await dst.send(new GetObjectCommand({ Bucket: bucket, Key: o.Key })));
    if (sha(body) !== sha(back)) failed.push(o.Key);
    count += 1; size += body.length;
  }
  token = page.NextContinuationToken;
} while (token);
console.log(`copied ${count} objects (${(size / 1048576).toFixed(1)} MiB), verification failures: ${failed.length}`);
if (failed.length) { console.error(failed.join('\n')); process.exit(1); }
