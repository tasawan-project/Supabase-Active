import React, { useState } from 'react';
import { Check, Copy, Database, Terminal, X } from 'lucide-react';
import { GET_FULL_SETUP_SQL } from '../services/supabaseChecker';
import { SupabaseProject } from '../types/supabaseMonitor';

interface SetupGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  missingProjects: SupabaseProject[];
}

function describeMissingFunctions(project: SupabaseProject): string {
  const missing: string[] = [];
  if (project.metrics.missingRpcFunction) missing.push('get_db_size_mb()');
  if (project.metrics.missingStorageRpcFunction) missing.push('get_storage_usage()');
  return missing.length > 0 ? missing.join(', ') : 'SQL RPC';
}

export const SetupGuideModal: React.FC<SetupGuideModalProps> = ({
  isOpen,
  onClose,
  missingProjects,
}) => {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(GET_FULL_SETUP_SQL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-guide-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2
                id="setup-guide-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                คู่มือติดตั้งฟังก์ชัน SQL (Database &amp; Storage RPC)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                จำเป็นสำหรับการอ่านขนาด Database และ Storage (Bucket / ไฟล์) บน GitHub Pages หรือ Static Host
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดคู่มือ"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {missingProjects.length > 0 && (
            <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
              <p className="font-semibold">
                โปรเจกต์ที่ตรวจพบว่ายังไม่ได้ติดตั้งฟังก์ชัน ({missingProjects.length} โปรเจกต์):
              </p>
              <ul className="list-disc list-inside space-y-0.5 font-medium">
                {missingProjects.map((p) => (
                  <li key={p.id}>
                    {p.name}{' '}
                    <span className="font-mono font-normal text-amber-700 dark:text-amber-300">
                      ({describeMissingFunctions(p)})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
            <li className="flex gap-2.5">
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                01.
              </span>
              <span>
                เปิดหน้า Dashboard ของโปรเจกต์ใน <strong>Supabase</strong> แล้วเข้าไปที่เมนู{' '}
                <strong>SQL Editor</strong>
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                02.
              </span>
              <span>
                คัดลอกโค้ด SQL ด้านล่าง (มีทั้ง <code className="font-mono">get_db_size_mb()</code> และ{' '}
                <code className="font-mono">get_storage_usage()</code>) ไปวางแล้วกดปุ่ม <strong>Run</strong>
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                03.
              </span>
              <span>
                กลับมาที่หน้านี้แล้วกดปุ่ม <strong>Ping &amp; Check Now</strong> เพื่อเริ่มดึงขนาด Database และ Storage
              </span>
            </li>
          </ol>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-950 text-slate-100">
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800">
              <span className="inline-flex items-center gap-2 text-xs font-mono text-slate-300">
                <Database className="w-3.5 h-3.5 text-emerald-400" />
                supapulse_metrics_rpc.sql
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    คัดลอกแล้ว
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    คัดลอก SQL
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 text-xs font-mono leading-relaxed overflow-x-auto text-emerald-300">
              <code>{GET_FULL_SETUP_SQL}</code>
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-end px-6 py-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 transition-colors cursor-pointer"
          >
            เข้าใจแล้ว
          </button>
        </div>
      </div>
    </div>
  );
};
