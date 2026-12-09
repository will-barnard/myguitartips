// All env reads live here so a missing value fails in one obvious place.
const env = process.env;

export const config = {
  port: Number(env.PORT || 3001),
  nodeEnv: env.NODE_ENV || 'development',
  publicUrl: (env.PUBLIC_URL || 'http://localhost:5173').replace(/\/$/, ''),
  db: {
    host: env.DB_HOST || 'localhost',
    port: Number(env.DB_PORT || 5432),
    database: env.DB_NAME || 'myguitartips',
    user: env.DB_USER || 'postgres',
    password: env.DB_PASSWORD || '',
  },
  email: {
    resendKey: env.RESEND_API_KEY || '',
    from: env.EMAIL_FROM || 'My Guitar Tips <hello@myguitartips.org>',
    replyTo: env.EMAIL_REPLY_TO || '',
  },
  r2: {
    accountId: env.R2_ACCOUNT_ID || '',
    accessKeyId: env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: env.R2_SECRET_ACCESS_KEY || '',
    privateBucket: env.R2_PRIVATE_BUCKET || 'mgt-private',
    publicBucket: env.R2_PUBLIC_BUCKET || 'mgt-public',
    publicBaseUrl: (env.R2_PUBLIC_BASE_URL || '').replace(/\/$/, ''),
    // Test/dev only: point at MinIO or another S3-compatible endpoint.
    endpoint: env.R2_ENDPOINT || '',
  },
  brewBucket: {
    url: env.BREW_BUCKET_URL || '',
    key: env.BREW_BUCKET_KEY || '',
    backupBucket: env.BREW_BUCKET_BACKUP_BUCKET || 'backups',
  },
  backupHour: Number(env.BACKUP_HOUR || 3),
  workDir: env.WORK_DIR || '/tmp/mgt-work',

  // Product limits. Presigned playback links outlive a long practice session
  // but not a shared link's usefulness.
  playbackTtlSeconds: 3 * 3600,
  uploadPartBytes: 16 * 1024 * 1024,     // 16 MB parts → a 2 GB file is 128 parts
  maxUploadBytes: 4 * 1024 ** 3,         // 4 GB; R2's own cap is far higher
  sessionDays: 60,
};

export const isProd = config.nodeEnv === 'production';
