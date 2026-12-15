import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Pencil,
  Terminal,
  Trash2,
} from 'lucide-react';
import { SupabaseProject } from '../types/supabaseMonitor';
import { UsageProgressBar } from './UsageProgressBar';

interface ProjectCardProps {
  project: SupabaseProject;
  onPing: (projectId: string) => void;
  onEdit: (project: SupabaseProject) => void;
  onDelete: (projectId: string) => void;
  onOpenSetupGuide: () => void;
}

function formatHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'ยังไม่เคยตรวจสอบ';
  try {
    return new Intl.DateTimeFormat('th-TH', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const ProjectCard: React.FC<ProjectCardProps> = ({
  project,
  onPing,
  onEdit,
  onDelete,
  onOpenSetupGuide,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { metrics } = project;
  const isChecking = metrics.status === 'checking';

  const statusMeta = (() => {
    if (isChecking) {
      return {
        label: 'Checking',
        icon: <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" />,
        textClass: 'text-emerald-700 dark:text-emerald-400',
      };
    }
    if (metrics.status === 'online') {
      return {
        label: 'Active / Online',
        icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
        textClass: 'text-emerald-700 dark:text-emerald-400',
      };
    }
    if (metrics.status === 'error') {
      return {
        label: 'Error',
        icon: <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" />,
        textClass: 'text-red-600 dark:text-red-400',
      };
    }
    return {
      label: 'รอตรวจสอบ',
      icon: <Clock className="w-4 h-4 text-slate-400 dark:text-slate-500" />,
      textClass: 'text-slate-600 dark:text-slate-400',
    };
  })();

  const storageSubText =
    metrics.bucketCount !== null
      ? `${metrics.bucketCount} Bucket${metrics.fileCount !== null ? ` · ${metrics.fileCount.toLocaleString()} ไฟล์` : ''}`
      : null;

  return (
    <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-5 transition-colors">
      {/* Header */}
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {project.name}
            </h3>
            <a
              href={project.supabaseUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-mono text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors max-w-full truncate mt-0.5"
            >
              <span className="truncate">{formatHost(project.supabaseUrl)}</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          </div>

          <div
            className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 whitespace-nowrap ${statusMeta.textClass}`}
          >
            {statusMeta.icon}
            <span>{statusMeta.label}</span>
          </div>
        </div>

        {/* Unboxed Metadata Line */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-0.5">
          <span className="font-mono tabular-nums">
            ล่าสุด: {formatTimestamp(metrics.lastCheckedAt)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Latency:{' '}
            <strong className="font-medium text-slate-800 dark:text-slate-200">
              {metrics.latencyMs !== null ? `${metrics.latencyMs} ms` : '-- ms'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Auth: {metrics.authOnline ? 'Awake' : metrics.status === 'idle' ? 'Pending' : 'Offline'}
          </span>
        </div>
      </div>

      {/* Progress Bars */}
      <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800/80">
        <UsageProgressBar
          kind="database"
          label="Database Usage"
          usedMb={metrics.dbUsedMb}
          quotaMb={project.dbQuotaMb}
          missingRpc={metrics.missingRpcFunction}
        />

        <UsageProgressBar
          kind="storage"
          label="Storage Usage"
          usedMb={metrics.storageUsedMb}
          quotaMb={project.storageQuotaMb}
          subText={storageSubText}
          missingRpc={metrics.missingStorageRpcFunction}
        />
      </div>

      {/* Inline Actionable Alerts (if missing RPC or error) */}
      {(metrics.missingRpcFunction || metrics.missingStorageRpcFunction || metrics.errorMessage) && (
        <div className="space-y-2">
          {(metrics.missingRpcFunction || metrics.missingStorageRpcFunction) && (
            <div className="flex items-start justify-between gap-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  {metrics.missingRpcFunction && metrics.missingStorageRpcFunction ? (
                    <>
                      ยังไม่ได้ติดตั้งฟังก์ชัน{' '}
                      <code className="font-mono font-semibold">get_db_size_mb()</code> และ{' '}
                      <code className="font-mono font-semibold">get_storage_usage()</code>{' '}
                      (จำเป็นสำหรับการอ่านขนาด DB และ Storage บน GitHub Pages)
                    </>
                  ) : metrics.missingRpcFunction ? (
                    <>
                      ยังไม่ได้ติดตั้งฟังก์ชัน{' '}
                      <code className="font-mono font-semibold">get_db_size_mb()</code>{' '}
                      ในฐานข้อมูลนี้
                    </>
                  ) : (
                    <>
                      ยังไม่ได้ติดตั้งฟังก์ชัน{' '}
                      <code className="font-mono font-semibold">get_storage_usage()</code>{' '}
                      — Storage RLS บล็อกการอ่าน Bucket/ไฟล์ผ่าน Publishable Key บน GitHub Pages
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenSetupGuide}
                className="inline-flex items-center gap-1 font-semibold text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                ดูโค้ด SQL
              </button>
            </div>
          )}

          {metrics.errorMessage && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 text-xs text-red-800 dark:text-red-200">
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed break-words">{metrics.errorMessage}</p>
            </div>
          )}
        </div>
      )}

      {/* Card Footer Actions */}
      <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => onPing(project.id)}
          disabled={isChecking}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isChecking ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              กำลังตรวจสอบ...
            </>
          ) : (
            <>
              <Activity className="w-3.5 h-3.5" />
              Ping &amp; Check Now
            </>
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {confirmDelete ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onDelete(project.id)}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-md bg-red-600 hover:bg-red-700 text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                ยืนยันลบ
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
              >
                ยกเลิก
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onEdit(project)}
                title="แก้ไขการตั้งค่าโปรเจกต์"
                aria-label={`แก้ไข ${project.name}`}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                title="ลบโปรเจกต์"
                aria-label={`ลบ ${project.name}`}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
};
