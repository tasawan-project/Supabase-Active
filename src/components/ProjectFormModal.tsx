import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Lock, RotateCcw, X } from 'lucide-react';
import { SupabaseProject, SupabaseProjectFormValues } from '../types/supabaseMonitor';
import { deriveDefaultJwksUrl } from '../utils/storage';

interface ProjectFormModalProps {
  isOpen: boolean;
  editingProject: SupabaseProject | null;
  onClose: () => void;
  onSubmit: (values: SupabaseProjectFormValues) => void;
}

const ENV_TEMPLATE = `SUPABASE_URL=""
SUPABASE_PUBLISHABLE_KEY=""
SUPABASE_SECRET_KEY=""
SUPABASE_JWKS_URL=""`;

function formatEnvBlock(project: SupabaseProject): string {
  const escapeQuotes = (val: string) => val.replace(/"/g, '\\"');
  return [
    `SUPABASE_URL="${escapeQuotes(project.supabaseUrl)}"`,
    `SUPABASE_PUBLISHABLE_KEY="${escapeQuotes(project.publishableKey)}"`,
    `SUPABASE_SECRET_KEY="${escapeQuotes(project.secretKey)}"`,
    `SUPABASE_JWKS_URL="${escapeQuotes(project.jwksUrl)}"`,
  ].join('\n');
}

function parseSupabaseEnvText(rawText: string): {
  supabaseUrl: string;
  publishableKey: string;
  secretKey: string;
  jwksUrl: string;
} {
  const envMap: Record<string, string> = {};
  const lines = rawText.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const withoutExport = trimmed.replace(/^export\s+/i, '');
    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex === -1) continue;

    const key = withoutExport.slice(0, eqIndex).trim().toUpperCase();
    let value = withoutExport.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      const commentIdx = value.indexOf(' #');
      if (commentIdx !== -1) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    envMap[key] = value.trim();
  }

  const supabaseUrl = envMap.SUPABASE_URL || envMap.NEXT_PUBLIC_SUPABASE_URL || envMap.VITE_SUPABASE_URL || '';
  const publishableKey =
    envMap.SUPABASE_PUBLISHABLE_KEY ||
    envMap.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    envMap.SUPABASE_ANON_KEY ||
    envMap.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';
  const secretKey =
    envMap.SUPABASE_SECRET_KEY || envMap.SUPABASE_SERVICE_ROLE_KEY || '';
  const jwksUrl = envMap.SUPABASE_JWKS_URL || '';

  return {
    supabaseUrl,
    publishableKey,
    secretKey,
    jwksUrl,
  };
}

export const ProjectFormModal: React.FC<ProjectFormModalProps> = ({
  isOpen,
  editingProject,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [envText, setEnvText] = useState(ENV_TEMPLATE);
  const [dbQuotaMb, setDbQuotaMb] = useState(500);
  const [storageQuotaMb, setStorageQuotaMb] = useState(1024);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingProject) {
      setName(editingProject.name);
      setEnvText(formatEnvBlock(editingProject));
      setDbQuotaMb(editingProject.dbQuotaMb);
      setStorageQuotaMb(editingProject.storageQuotaMb);
    } else {
      setName('');
      setEnvText(ENV_TEMPLATE);
      setDbQuotaMb(500);
      setStorageQuotaMb(1024);
    }
    setFormError(null);
  }, [isOpen, editingProject]);

  const parsed = useMemo(() => parseSupabaseEnvText(envText), [envText]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedUrl = parsed.supabaseUrl.trim();
    const trimmedSecret = parsed.secretKey.trim();
    const trimmedJwks = parsed.jwksUrl.trim() || deriveDefaultJwksUrl(trimmedUrl);

    if (!trimmedName) {
      setFormError('กรุณาระบุชื่อโปรเจกต์');
      return;
    }
    if (!trimmedUrl) {
      setFormError('กรุณากรอกค่า SUPABASE_URL="..." ในช่องข้อมูล');
      return;
    }
    try {
      new URL(trimmedUrl);
    } catch {
      setFormError('รูปแบบ SUPABASE_URL ไม่ถูกต้อง (เช่น https://xyz.supabase.co)');
      return;
    }
    if (!trimmedSecret) {
      setFormError('กรุณากรอกค่า SUPABASE_SECRET_KEY="..." เพื่อใช้อ่านขนาด Database และ Storage');
      return;
    }
    if (!trimmedJwks) {
      setFormError('กรุณาระบุ SUPABASE_JWKS_URL หรือตรวจสอบ SUPABASE_URL ให้ถูกต้อง');
      return;
    }

    onSubmit({
      name: trimmedName,
      supabaseUrl: trimmedUrl,
      publishableKey: parsed.publishableKey.trim(),
      secretKey: trimmedSecret,
      jwksUrl: trimmedJwks,
      dbQuotaMb: Number(dbQuotaMb) > 0 ? Number(dbQuotaMb) : 500,
      storageQuotaMb: Number(storageQuotaMb) > 0 ? Number(storageQuotaMb) : 1024,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-modal-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="project-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {editingProject ? 'แก้ไขโปรเจกต์ Supabase' : 'เพิ่มโปรเจกต์ Supabase ใหม่'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              ข้อมูลคีย์ทั้งหมดจะถูกบันทึกไว้ใน LocalStorage ของเบราว์เซอร์นี้เท่านั้น
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {formError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          <div>
            <label
              htmlFor="project-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              ชื่อโปรเจกต์ (Project Name) *
            </label>
            <input
              id="project-name"
              type="text"
              required
              placeholder="เช่น Production E-Commerce API"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-600"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="supabase-env-textarea"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                วางค่า Config ของ Supabase (รูปแบบ .env) *
              </label>
              <button
                type="button"
                onClick={() => setEnvText(ENV_TEMPLATE)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                รีเซ็ตเทมเพลต
              </button>
            </div>

            <textarea
              id="supabase-env-textarea"
              rows={6}
              spellCheck={false}
              value={envText}
              onChange={(e) => {
                setEnvText(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder={ENV_TEMPLATE}
              className="w-full px-3.5 py-3 text-xs sm:text-sm font-mono leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-600 resize-y"
            />

            {/* Live Parsed Summary */}
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span
                className={
                  parsed.supabaseUrl
                    ? 'inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium'
                    : 'text-slate-400 dark:text-slate-500'
                }
              >
                {parsed.supabaseUrl && <CheckCircle2 className="w-3.5 h-3.5" />}
                URL {parsed.supabaseUrl ? 'พร้อม' : 'รอระบุ'}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  parsed.publishableKey
                    ? 'inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium'
                    : 'text-slate-400 dark:text-slate-500'
                }
              >
                {parsed.publishableKey && <CheckCircle2 className="w-3.5 h-3.5" />}
                Publishable Key {parsed.publishableKey ? 'พร้อม' : '(แนะนำสำหรับ GitHub Pages)'}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  parsed.secretKey
                    ? 'inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium'
                    : 'text-slate-400 dark:text-slate-500'
                }
              >
                {parsed.secretKey && <CheckCircle2 className="w-3.5 h-3.5" />}
                Secret Key {parsed.secretKey ? 'พร้อม' : 'รอระบุ'}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  parsed.jwksUrl || parsed.supabaseUrl
                    ? 'inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium'
                    : 'text-slate-400 dark:text-slate-500'
                }
              >
                {(parsed.jwksUrl || parsed.supabaseUrl) && (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                JWKS {parsed.jwksUrl ? 'พร้อม' : parsed.supabaseUrl ? 'สร้างอัตโนมัติ' : 'รอระบุ'}
              </span>
            </div>

            <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              รองรับการวางค่าจากไฟล์ .env โดยตรง (หากเว้น SUPABASE_JWKS_URL ว่างไว้ ระบบจะสร้างให้อัตโนมัติ)
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label
                htmlFor="db-quota"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                โควตา Database สูงสุด (MB)
              </label>
              <input
                id="db-quota"
                type="number"
                min={1}
                step="any"
                required
                value={dbQuotaMb}
                onChange={(e) => setDbQuotaMb(Number(e.target.value) || 500)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="storage-quota"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                โควตา Storage สูงสุด (MB)
              </label>
              <input
                id="storage-quota"
                type="number"
                min={1}
                step="any"
                required
                value={storageQuotaMb}
                onChange={(e) => setStorageQuotaMb(Number(e.target.value) || 1024)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              {editingProject ? 'บันทึกการแก้ไข' : 'เพิ่มโปรเจกต์'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
