import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const BYTES_PER_MB = 1024 * 1024;

interface CheckRequestBody {
  supabaseUrl?: string;
  publishableKey?: string;
  secretKey?: string;
  jwksUrl?: string;
}

interface BucketUsageDetail {
  name: string;
  isPublic: boolean;
  fileCount: number;
  sizeBytes: number;
  sizeMb: number;
}

function normalizeUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isMissingRpcError(
  error: { code?: string; message?: string; details?: string } | null
): boolean {
  if (!error) return false;
  const code = (error.code || '').toUpperCase();
  const msg = (error.message || '').toLowerCase();
  const details = (error.details || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist') ||
    details.includes('get_db_size_mb')
  );
}

function parseRpcDbSize(data: unknown): number | null {
  if (typeof data === 'number' && Number.isFinite(data)) {
    return Number(data.toFixed(2));
  }
  if (typeof data === 'string') {
    const parsed = Number(data);
    return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : null;
  }
  if (Array.isArray(data) && data.length > 0) {
    return parseRpcDbSize(data[0]);
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if ('get_db_size_mb' in obj) {
      return parseRpcDbSize(obj.get_db_size_mb);
    }
    const firstVal = Object.values(obj)[0];
    return parseRpcDbSize(firstVal);
  }
  return null;
}

interface ParsedStorageUsage {
  bucketCount: number;
  fileCount: number;
  storageUsedMb: number;
  buckets: BucketUsageDetail[];
}

function parseRpcStorageUsage(data: unknown): ParsedStorageUsage | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  const obj = data as Record<string, unknown>;
  const rawBuckets = Array.isArray(obj.buckets) ? obj.buckets : null;
  if (!rawBuckets) {
    return null;
  }

  const buckets: BucketUsageDetail[] = rawBuckets
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const sizeBytesRaw = Number(item.sizeBytes ?? 0);
      const sizeBytes = Number.isFinite(sizeBytesRaw) && sizeBytesRaw >= 0 ? sizeBytesRaw : 0;
      const fileCountRaw = Number(item.fileCount ?? 0);
      const fileCount = Number.isFinite(fileCountRaw) && fileCountRaw >= 0 ? Math.trunc(fileCountRaw) : 0;
      return {
        name: String(item.name || 'unnamed'),
        isPublic: Boolean(item.isPublic),
        fileCount,
        sizeBytes,
        sizeMb: Number((sizeBytes / BYTES_PER_MB).toFixed(2)),
      };
    });

  const totalBytesRaw = Number(obj.sizeBytes ?? buckets.reduce((sum, b) => sum + b.sizeBytes, 0));
  const totalBytes = Number.isFinite(totalBytesRaw) && totalBytesRaw >= 0 ? totalBytesRaw : 0;
  const bucketCountRaw = Number(obj.bucketCount ?? buckets.length);
  const fileCountRaw = Number(
    obj.fileCount ?? buckets.reduce((sum, b) => sum + b.fileCount, 0)
  );

  return {
    bucketCount: Number.isFinite(bucketCountRaw) ? Math.trunc(bucketCountRaw) : buckets.length,
    fileCount: Number.isFinite(fileCountRaw)
      ? Math.trunc(fileCountRaw)
      : buckets.reduce((sum, b) => sum + b.fileCount, 0),
    storageUsedMb: Number((totalBytes / BYTES_PER_MB).toFixed(2)),
    buckets,
  };
}

async function calculateBucketUsage(
  supabase: SupabaseClient,
  bucketName: string,
  isPublic: boolean
): Promise<BucketUsageDetail> {
  let totalBytes = 0;
  let fileCount = 0;

  async function walkFolder(prefix: string): Promise<void> {
    let offset = 0;
    const limit = 1000;

    while (true) {
      const { data: items, error } = await supabase.storage
        .from(bucketName)
        .list(prefix, {
          limit,
          offset,
          sortBy: { column: 'name', order: 'asc' },
        });

      if (error) {
        throw new Error(`Bucket "${bucketName}": ${error.message}`);
      }

      if (!items || items.length === 0) {
        break;
      }

      for (const item of items) {
        if (!item.name || item.name === '.emptyFolderPlaceholder') continue;
        const isFolder = item.id === null || item.metadata === null;
        if (isFolder) {
          const nextPrefix = prefix ? `${prefix}/${item.name}` : item.name;
          await walkFolder(nextPrefix);
        } else {
          const size = Number(item.metadata?.size ?? 0);
          if (Number.isFinite(size) && size >= 0) {
            totalBytes += size;
          }
          fileCount += 1;
        }
      }

      if (items.length < limit) {
        break;
      }
      offset += limit;
    }
  }

  await walkFolder('');

  return {
    name: bucketName,
    isPublic,
    fileCount,
    sizeBytes: totalBytes,
    sizeMb: Number((totalBytes / BYTES_PER_MB).toFixed(2)),
  };
}

async function runSupabaseCheck(body: CheckRequestBody) {
  const checkedAt = new Date().toISOString();
  const cleanUrl = normalizeUrl(String(body.supabaseUrl || ''));
  const secretKey = String(body.secretKey || '').trim();
  const rawJwksUrl = String(body.jwksUrl || '').trim();
  const targetJwksUrl =
    rawJwksUrl || (cleanUrl ? `${cleanUrl}/auth/v1/.well-known/jwks.json` : '');

  let authOnline = false;
  let latencyMs: number | null = null;
  let jwksError: string | null = null;

  if (!targetJwksUrl || !isValidHttpUrl(targetJwksUrl)) {
    jwksError = 'SUPABASE_JWKS_URL ไม่ถูกต้อง';
  } else {
    const startTime = performance.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(targetJwksUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      latencyMs = Math.round(performance.now() - startTime);
      if (!response.ok) {
        jwksError = `JWKS ตอบกลับสถานะ HTTP ${response.status}`;
      } else {
        await response.text();
        authOnline = true;
      }
    } catch (err) {
      latencyMs = Math.round(performance.now() - startTime);
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.toLowerCase().includes('abort')) {
        jwksError = 'JWKS Request หมดเวลา (Timeout > 15s)';
      } else {
        jwksError = `เชื่อมต่อ JWKS ไม่สำเร็จ: ${errMsg}`;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  let dbUsedMb: number | null = null;
  let missingRpcFunction = false;
  let dbError: string | null = null;

  let storageUsedMb: number | null = null;
  let bucketCount: number | null = null;
  let fileCount: number | null = null;
  let buckets: BucketUsageDetail[] = [];
  let storageError: string | null = null;

  if (!cleanUrl || !isValidHttpUrl(cleanUrl) || !secretKey) {
    dbError = 'ขาด SUPABASE_URL หรือ SUPABASE_SECRET_KEY ที่ถูกต้อง';
  } else {
    const supabase = createClient(cleanUrl, secretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });

    const [rpcResult, storageRpcResult] = await Promise.all([
      supabase.rpc('get_db_size_mb'),
      supabase.rpc('get_storage_usage'),
    ]);

    if (rpcResult.error) {
      if (isMissingRpcError(rpcResult.error)) {
        missingRpcFunction = true;
      } else {
        dbError = `DB RPC Error: ${rpcResult.error.message}`;
      }
    } else {
      const parsedDb = parseRpcDbSize(rpcResult.data);
      if (parsedDb === null) {
        dbError = 'ไม่สามารถแปลงค่าขนาด Database จาก get_db_size_mb() ได้';
      } else {
        dbUsedMb = parsedDb;
      }
    }

    const parsedRpcStorage = !storageRpcResult.error
      ? parseRpcStorageUsage(storageRpcResult.data)
      : null;

    if (parsedRpcStorage) {
      bucketCount = parsedRpcStorage.bucketCount;
      fileCount = parsedRpcStorage.fileCount;
      storageUsedMb = parsedRpcStorage.storageUsedMb;
      buckets = parsedRpcStorage.buckets;
    } else {
      const bucketsResult = await supabase.storage.listBuckets();
      if (bucketsResult.error) {
        storageError = `Storage Error: ${bucketsResult.error.message}`;
      } else {
        const bucketList = bucketsResult.data ?? [];
        bucketCount = bucketList.length;

        try {
          const bucketDetails = await Promise.all(
            bucketList.map((bucket) =>
              calculateBucketUsage(supabase, bucket.name, Boolean(bucket.public))
            )
          );
          buckets = bucketDetails;
          const totalBytes = bucketDetails.reduce((sum, b) => sum + b.sizeBytes, 0);
          fileCount = bucketDetails.reduce((sum, b) => sum + b.fileCount, 0);
          storageUsedMb = Number((totalBytes / BYTES_PER_MB).toFixed(2));
        } catch (err) {
          storageError =
            err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการคำนวณขนาด Storage';
        }
      }
    }
  }

  const errors = [jwksError, dbError, storageError].filter(Boolean) as string[];
  const hasFatalError = errors.length > 0;

  return {
    status: hasFatalError ? 'error' : 'online',
    authOnline,
    latencyMs,
    dbUsedMb,
    storageUsedMb,
    bucketCount,
    fileCount,
    buckets,
    missingRpcFunction,
    missingStorageRpcFunction: false,
    lastCheckedAt: checkedAt,
    errorMessage: errors.length > 0 ? errors.join(' | ') : null,
  };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/check-supabase', async (req, res) => {
    try {
      const body = (req.body || {}) as CheckRequestBody;
      const metrics = await runSupabaseCheck(body);
      res.json(metrics);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Internal server error';
      res.status(500).json({ error: msg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SupaPulse server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
