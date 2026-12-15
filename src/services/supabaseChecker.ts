import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  BucketUsageDetail,
  ProjectCheckMetrics,
  SupabaseProject,
} from '../types/supabaseMonitor';
import { deriveDefaultJwksUrl, normalizeSupabaseUrl } from '../utils/storage';

export const GET_DB_SIZE_SQL = `-- 1. สร้างฟังก์ชันอ่านขนาด Database (หน่วย MB)
CREATE OR REPLACE FUNCTION public.get_db_size_mb()
RETURNS numeric
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT round((pg_database_size(current_database())::numeric / 1048576.0), 2);
$$;

GRANT EXECUTE ON FUNCTION public.get_db_size_mb() TO anon, authenticated, service_role;`;

export const GET_STORAGE_USAGE_SQL = `-- 2. สร้างฟังก์ชันอ่านขนาด Storage, จำนวน Bucket และจำนวนไฟล์ (รองรับ GitHub Pages / Static Hosting)
CREATE OR REPLACE FUNCTION public.get_storage_usage()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH bucket_stats AS (
    SELECT
      b.name,
      COALESCE(b.public, false) AS is_public,
      COUNT(o.id) FILTER (
        WHERE o.id IS NOT NULL
          AND COALESCE(o.name, '') <> ''
          AND o.name <> '.emptyFolderPlaceholder'
          AND o.name NOT LIKE '%/.emptyFolderPlaceholder'
          AND o.metadata IS NOT NULL
      )::int AS file_count,
      COALESCE(
        SUM(
          CASE
            WHEN o.id IS NOT NULL
              AND COALESCE(o.name, '') <> ''
              AND o.name <> '.emptyFolderPlaceholder'
              AND o.name NOT LIKE '%/.emptyFolderPlaceholder'
              AND (o.metadata->>'size') ~ '^\\d+$'
            THEN (o.metadata->>'size')::bigint
            ELSE 0
          END
        ),
        0
      )::bigint AS size_bytes
    FROM storage.buckets b
    LEFT JOIN storage.objects o ON o.bucket_id = b.id
    GROUP BY b.id, b.name, b.public
  )
  SELECT jsonb_build_object(
    'bucketCount', (SELECT COUNT(*)::int FROM bucket_stats),
    'fileCount', COALESCE((SELECT SUM(file_count)::int FROM bucket_stats), 0),
    'sizeBytes', COALESCE((SELECT SUM(size_bytes)::bigint FROM bucket_stats), 0),
    'buckets', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'name', name,
            'isPublic', is_public,
            'fileCount', file_count,
            'sizeBytes', size_bytes,
            'sizeMb', ROUND((size_bytes::numeric / 1048576.0), 2)
          )
          ORDER BY name ASC
        )
        FROM bucket_stats
      ),
      '[]'::jsonb
    )
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_storage_usage() TO anon, authenticated, service_role;`;

export const GET_FULL_SETUP_SQL = `${GET_DB_SIZE_SQL}\n\n${GET_STORAGE_USAGE_SQL}`;

const BYTES_PER_MB = 1024 * 1024;

function isMissingRpcError(error: { code?: string; message?: string; details?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code || '').toUpperCase();
  const msg = (error.message || '').toLowerCase();
  const details = (error.details || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist') ||
    details.includes('get_db_size_mb') ||
    details.includes('get_storage_usage')
  );
}

function isForbiddenSecretInBrowserError(error: { message?: string } | null): boolean {
  if (!error) return false;
  return (error.message || '').toLowerCase().includes('forbidden use of secret api key in browser');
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

async function checkViaServerProxy(
  project: SupabaseProject
): Promise<ProjectCheckMetrics | null> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch('/api/check-supabase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        supabaseUrl: project.supabaseUrl,
        publishableKey: project.publishableKey,
        secretKey: project.secretKey,
        jwksUrl: project.jwksUrl,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return null;
    }

    const payload = (await response.json()) as ProjectCheckMetrics;
    if (!payload || typeof payload.status !== 'string') {
      return null;
    }
    return {
      ...payload,
      missingStorageRpcFunction: Boolean(payload.missingStorageRpcFunction),
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function checkDirectFromBrowser(
  project: SupabaseProject
): Promise<ProjectCheckMetrics> {
  const checkedAt = new Date().toISOString();
  const cleanUrl = normalizeSupabaseUrl(project.supabaseUrl);
  const targetJwksUrl = project.jwksUrl.trim() || deriveDefaultJwksUrl(cleanUrl);

  let authOnline = false;
  let latencyMs: number | null = null;
  let jwksError: string | null = null;

  if (!targetJwksUrl) {
    jwksError = 'ยังไม่ได้ระบุ SUPABASE_JWKS_URL';
  } else {
    const startTime = performance.now();
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15000);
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
      window.clearTimeout(timeoutId);
    }
  }

  let dbUsedMb: number | null = null;
  let missingRpcFunction = false;
  let missingStorageRpcFunction = false;
  let dbError: string | null = null;

  let storageUsedMb: number | null = null;
  let bucketCount: number | null = null;
  let fileCount: number | null = null;
  let buckets: BucketUsageDetail[] = [];
  let storageError: string | null = null;

  const secretKey = project.secretKey.trim();
  const publishableKey = project.publishableKey.trim();

  if (!cleanUrl || (!secretKey && !publishableKey)) {
    dbError = 'ขาด SUPABASE_URL หรือ API Key';
  } else {
    const createSupaClient = (key: string) =>
      createClient(cleanUrl, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });

    // Skip doomed sb_secret_* browser calls when publishableKey is already provided
    let usingPublishableKey = !secretKey || (secretKey.startsWith('sb_secret_') && Boolean(publishableKey));
    let activeClient = createSupaClient(usingPublishableKey ? publishableKey : secretKey);

    let [rpcResult, storageRpcResult] = await Promise.all([
      activeClient.rpc('get_db_size_mb'),
      activeClient.rpc('get_storage_usage'),
    ]);

    // If Supabase gateway blocks secretKey in browser Origin, retry with publishableKey if available
    if (
      !usingPublishableKey &&
      (isForbiddenSecretInBrowserError(rpcResult.error) ||
        isForbiddenSecretInBrowserError(storageRpcResult.error)) &&
      publishableKey &&
      publishableKey !== secretKey
    ) {
      usingPublishableKey = true;
      activeClient = createSupaClient(publishableKey);
      [rpcResult, storageRpcResult] = await Promise.all([
        activeClient.rpc('get_db_size_mb'),
        activeClient.rpc('get_storage_usage'),
      ]);
    }

    if (rpcResult.error) {
      if (isMissingRpcError(rpcResult.error)) {
        missingRpcFunction = true;
      } else if (isForbiddenSecretInBrowserError(rpcResult.error)) {
        dbError =
          'Supabase บล็อกการใช้คีย์ sb_secret_ โดยตรงจากเบราว์เซอร์ กรุณาใส่ SUPABASE_PUBLISHABLE_KEY หรือใช้งานผ่านโหมด Server Proxy';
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

    if (!storageRpcResult.error) {
      const parsedStorage = parseRpcStorageUsage(storageRpcResult.data);
      if (!parsedStorage) {
        storageError = 'ไม่สามารถแปลงค่าขนาด Storage จาก get_storage_usage() ได้';
      } else {
        bucketCount = parsedStorage.bucketCount;
        fileCount = parsedStorage.fileCount;
        storageUsedMb = parsedStorage.storageUsedMb;
        buckets = parsedStorage.buckets;
      }
    } else if (isForbiddenSecretInBrowserError(storageRpcResult.error)) {
      storageError =
        'Storage Error: Supabase บล็อกการใช้ sb_secret_ จากเบราว์เซอร์โดยตรง กรุณาใส่ SUPABASE_PUBLISHABLE_KEY';
    } else if (isMissingRpcError(storageRpcResult.error)) {
      // Fallback to Storage API (works for secretKey or public-policy buckets, but RLS hides private buckets under publishableKey)
      const bucketsResult = await activeClient.storage.listBuckets();
      if (bucketsResult.error) {
        if (isForbiddenSecretInBrowserError(bucketsResult.error)) {
          storageError =
            'Storage Error: Supabase บล็อกการใช้ sb_secret_ จากเบราว์เซอร์โดยตรง';
        } else {
          storageError = `Storage Error: ${bucketsResult.error.message}`;
        }
      } else {
        const bucketList = bucketsResult.data ?? [];
        if (usingPublishableKey && bucketList.length === 0) {
          // Under publishable/anon key, Storage RLS silently returns [] instead of an error
          missingStorageRpcFunction = true;
        } else {
          bucketCount = bucketList.length;
          try {
            const bucketDetails = await Promise.all(
              bucketList.map((bucket) =>
                calculateBucketUsage(activeClient, bucket.name, Boolean(bucket.public))
              )
            );
            buckets = bucketDetails;
            const totalBytes = bucketDetails.reduce((sum, b) => sum + b.sizeBytes, 0);
            fileCount = bucketDetails.reduce((sum, b) => sum + b.fileCount, 0);
            storageUsedMb = Number((totalBytes / BYTES_PER_MB).toFixed(2));
            if (usingPublishableKey) {
              missingStorageRpcFunction = true;
            }
          } catch (err) {
            storageError =
              err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการคำนวณขนาด Storage';
          }
        }
      }
    } else {
      storageError = `Storage RPC Error: ${storageRpcResult.error.message}`;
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
    missingStorageRpcFunction,
    lastCheckedAt: checkedAt,
    errorMessage: errors.length > 0 ? errors.join(' | ') : null,
  };
}

export async function pingAndCheckProject(
  project: SupabaseProject
): Promise<ProjectCheckMetrics> {
  // Prefer backend /api/check-supabase proxy so sb_secret_* works cleanly without browser Origin restriction
  const serverMetrics = await checkViaServerProxy(project);
  if (serverMetrics) {
    return serverMetrics;
  }

  // Fallback to direct browser check (with publishableKey + SQL RPC on static host like GitHub Pages)
  return checkDirectFromBrowser(project);
}
