import {
  ActivityLogEntry,
  AppSettings,
  ExportConfigBundle,
  ProjectCheckMetrics,
  SupabaseProject,
  SupabaseProjectFormValues,
} from '../types/supabaseMonitor';

const PROJECTS_STORAGE_KEY = 'supapulse_projects_v1';
const LOGS_STORAGE_KEY = 'supapulse_activity_logs_v1';
const SETTINGS_STORAGE_KEY = 'supapulse_settings_v1';
const MAX_LOGS = 120;

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyMetrics(): ProjectCheckMetrics {
  return {
    status: 'idle',
    authOnline: false,
    latencyMs: null,
    dbUsedMb: null,
    storageUsedMb: null,
    bucketCount: null,
    fileCount: null,
    buckets: [],
    missingRpcFunction: false,
    missingStorageRpcFunction: false,
    lastCheckedAt: null,
    errorMessage: null,
  };
}

export function normalizeSupabaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

export function deriveDefaultJwksUrl(supabaseUrl: string): string {
  const clean = normalizeSupabaseUrl(supabaseUrl);
  if (!clean) return '';
  return `${clean}/auth/v1/.well-known/jwks.json`;
}

export function loadProjects(): SupabaseProject[] {
  try {
    const raw = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => ({
      id: String(item.id || generateId()),
      name: String(item.name || 'Untitled Project'),
      supabaseUrl: normalizeSupabaseUrl(String(item.supabaseUrl || '')),
      publishableKey: String(item.publishableKey || ''),
      secretKey: String(item.secretKey || ''),
      jwksUrl: String(item.jwksUrl || deriveDefaultJwksUrl(String(item.supabaseUrl || ''))),
      dbQuotaMb: Number(item.dbQuotaMb) > 0 ? Number(item.dbQuotaMb) : 500,
      storageQuotaMb: Number(item.storageQuotaMb) > 0 ? Number(item.storageQuotaMb) : 1024,
      createdAt: String(item.createdAt || new Date().toISOString()),
      updatedAt: String(item.updatedAt || new Date().toISOString()),
      metrics: {
        ...createEmptyMetrics(),
        ...(item.metrics || {}),
        status: item.metrics?.status === 'checking' ? 'idle' : item.metrics?.status || 'idle',
        missingStorageRpcFunction: Boolean(item.metrics?.missingStorageRpcFunction),
        buckets: Array.isArray(item.metrics?.buckets) ? item.metrics.buckets : [],
      },
    }));
  } catch {
    return [];
  }
}

export function saveProjects(projects: SupabaseProject[]): void {
  try {
    localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
  } catch (err) {
    console.error('Failed to save projects to localStorage:', err);
  }
}

export function loadActivityLogs(): ActivityLogEntry[] {
  try {
    const raw = localStorage.getItem(LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

export function saveActivityLogs(logs: ActivityLogEntry[]): void {
  try {
    localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(logs.slice(0, MAX_LOGS)));
  } catch (err) {
    console.error('Failed to save logs to localStorage:', err);
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return {
        autoPingMinutes: 60,
        theme: 'light',
        nextAutoPingAt: Date.now() + 60 * 60 * 1000,
      };
    }
    const parsed = JSON.parse(raw);
    const validIntervals = [0, 15, 30, 60, 360, 1440, 4320, 10080];
    const autoPingMinutes = validIntervals.includes(Number(parsed.autoPingMinutes))
      ? (Number(parsed.autoPingMinutes) as AppSettings['autoPingMinutes'])
      : 60;
    const theme = parsed.theme === 'dark' ? 'dark' : 'light';
    const rawNextAt = Number(parsed.nextAutoPingAt);
    const nextAutoPingAt =
      autoPingMinutes > 0
        ? Number.isFinite(rawNextAt) && rawNextAt > 0
          ? rawNextAt
          : Date.now() + autoPingMinutes * 60 * 1000
        : null;
    return { autoPingMinutes, theme, nextAutoPingAt };
  } catch {
    return {
      autoPingMinutes: 60,
      theme: 'light',
      nextAutoPingAt: Date.now() + 60 * 60 * 1000,
    };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    console.error('Failed to save settings to localStorage:', err);
  }
}

export function buildExportBundle(projects: SupabaseProject[]): ExportConfigBundle {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      supabaseUrl: p.supabaseUrl,
      publishableKey: p.publishableKey,
      secretKey: p.secretKey,
      jwksUrl: p.jwksUrl,
      dbQuotaMb: p.dbQuotaMb,
      storageQuotaMb: p.storageQuotaMb,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
  };
}

export function parseImportedProjects(jsonText: string): SupabaseProject[] {
  const parsed = JSON.parse(jsonText);
  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.projects)
      ? parsed.projects
      : [];

  if (rawList.length === 0) {
    throw new Error('ไม่พบรายการโปรเจกต์ในไฟล์ JSON ที่นำเข้า');
  }

  const now = new Date().toISOString();
  const validated: SupabaseProject[] = rawList.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`ข้อมูลโปรเจกต์ลำดับที่ ${idx + 1} ไม่ถูกต้อง`);
    }
    const record = entry as Record<string, unknown>;
    const name = String(record.name || '').trim();
    const supabaseUrl = normalizeSupabaseUrl(String(record.supabaseUrl || ''));
    const secretKey = String(record.secretKey || '').trim();
    const publishableKey = String(record.publishableKey || '').trim();
    const jwksUrl = String(record.jwksUrl || deriveDefaultJwksUrl(supabaseUrl)).trim();

    if (!name || !supabaseUrl || !secretKey) {
      throw new Error(
        `โปรเจกต์ลำดับที่ ${idx + 1} ขาดข้อมูลจำเป็น (name, supabaseUrl หรือ secretKey)`
      );
    }

    return {
      id: String(record.id || generateId()),
      name,
      supabaseUrl,
      publishableKey,
      secretKey,
      jwksUrl,
      dbQuotaMb: Number(record.dbQuotaMb) > 0 ? Number(record.dbQuotaMb) : 500,
      storageQuotaMb: Number(record.storageQuotaMb) > 0 ? Number(record.storageQuotaMb) : 1024,
      createdAt: String(record.createdAt || now),
      updatedAt: now,
      metrics: createEmptyMetrics(),
    };
  });

  return validated;
}

export function createProjectRecord(values: SupabaseProjectFormValues): SupabaseProject {
  const now = new Date().toISOString();
  const cleanUrl = normalizeSupabaseUrl(values.supabaseUrl);
  return {
    id: generateId(),
    name: values.name.trim(),
    supabaseUrl: cleanUrl,
    publishableKey: values.publishableKey.trim(),
    secretKey: values.secretKey.trim(),
    jwksUrl: values.jwksUrl.trim() || deriveDefaultJwksUrl(cleanUrl),
    dbQuotaMb: values.dbQuotaMb > 0 ? values.dbQuotaMb : 500,
    storageQuotaMb: values.storageQuotaMb > 0 ? values.storageQuotaMb : 1024,
    createdAt: now,
    updatedAt: now,
    metrics: createEmptyMetrics(),
  };
}
