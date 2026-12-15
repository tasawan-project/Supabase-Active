export type ProjectStatus = 'idle' | 'checking' | 'online' | 'error';

export interface BucketUsageDetail {
  name: string;
  isPublic: boolean;
  fileCount: number;
  sizeBytes: number;
  sizeMb: number;
}

export interface ProjectCheckMetrics {
  status: ProjectStatus;
  authOnline: boolean;
  latencyMs: number | null;
  dbUsedMb: number | null;
  storageUsedMb: number | null;
  bucketCount: number | null;
  fileCount: number | null;
  buckets: BucketUsageDetail[];
  missingRpcFunction: boolean;
  missingStorageRpcFunction: boolean;
  lastCheckedAt: string | null;
  errorMessage: string | null;
}

export interface SupabaseProject {
  id: string;
  name: string;
  supabaseUrl: string;
  publishableKey: string;
  secretKey: string;
  jwksUrl: string;
  dbQuotaMb: number;
  storageQuotaMb: number;
  createdAt: string;
  updatedAt: string;
  metrics: ProjectCheckMetrics;
}

export interface SupabaseProjectFormValues {
  name: string;
  supabaseUrl: string;
  publishableKey: string;
  secretKey: string;
  jwksUrl: string;
  dbQuotaMb: number;
  storageQuotaMb: number;
}

export type ActivityType = 'manual_ping' | 'auto_ping' | 'config' | 'backup';

export type ActivityStatus = 'online' | 'warning' | 'error' | 'info';

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  projectId: string | null;
  projectName: string;
  type: ActivityType;
  status: ActivityStatus;
  latencyMs: number | null;
  dbUsedMb: number | null;
  storageUsedMb: number | null;
  message: string;
}

export type AutoPingIntervalMinutes = 0 | 15 | 30 | 60 | 360 | 1440 | 4320 | 10080;

export interface AppSettings {
  autoPingMinutes: AutoPingIntervalMinutes;
  theme: 'light' | 'dark';
  nextAutoPingAt?: number | null;
}

export interface ExportConfigBundle {
  version: 1;
  exportedAt: string;
  projects: Array<{
    id: string;
    name: string;
    supabaseUrl: string;
    publishableKey: string;
    secretKey: string;
    jwksUrl: string;
    dbQuotaMb: number;
    storageQuotaMb: number;
    createdAt?: string;
    updatedAt?: string;
  }>;
}
