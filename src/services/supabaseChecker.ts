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

-- 2. กำหนดสิทธิ์ให้ Supabase Client เรียกใช้ผ่าน RPC ได้
GRANT EXECUTE ON FUNCTION public.get_db_size_mb() TO anon, authenticated, service_role;`;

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
    details.includes('get_db_size_mb')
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
    return payload;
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

    let activeClient = createSupaClient(secretKey || publishableKey);
    let [rpcResult, bucketsResult] = await Promise.all([
      activeClient.rpc('get_db_size_mb'),
      activeClient.storage.listBuckets(),
    ]);

    // If Supabase gateway blocks sb_secret_ in browser Origin, retry with publishableKey if available
    if (
      (isForbiddenSecretInBrowserError(rpcResult.error) ||
        isForbiddenSecretInBrowserError(bucketsResult.error)) &&
      publishableKey &&
      publishableKey !== secretKey
    ) {
      activeClient = createSupaClient(publishableKey);
      [rpcResult, bucketsResult] = await Promise.all([
        activeClient.rpc('get_db_size_mb'),
        activeClient.storage.listBuckets(),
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

    if (bucketsResult.error) {
      if (isForbiddenSecretInBrowserError(bucketsResult.error)) {
        storageError =
          'Storage Error: Supabase บล็อกการใช้ sb_secret_ จากเบราว์เซอร์โดยตรง';
      } else {
        storageError = `Storage Error: ${bucketsResult.error.message}`;
      }
    } else {
      const bucketList = bucketsResult.data ?? [];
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
      } catch (err) {
        storageError =
          err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการคำนวณขนาด Storage';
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

  // Fallback to direct browser check (with publishableKey retry if on static host like GitHub Pages)
  return checkDirectFromBrowser(project);
}
